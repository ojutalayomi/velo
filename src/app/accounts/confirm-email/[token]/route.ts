import { jwtVerify } from "jose";
import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";

import { hashSecret, newSecret, RESET_TTL_MS, secretMatches, SIGNUP_COOKIE, SIGNUP_COOKIE_PATH } from "@/lib/accountTokens";
import { setCookie } from "@/lib/auth";
import { originFromHeaders } from "@/lib/sessionOrigin";
import { clientAddress, consumeThrottles, emailLinkThrottleRules } from "@/lib/authThrottle";
import { SocialMediaUser, UserSchema } from "@/lib/class/User";
import { sendConfirmationEmail } from "@/lib/email";
import { MongoDBClient } from "@/lib/mongodb";
import { siteUrl } from "@/lib/siteUrl";

export async function GET(request: Request) {
  const token = request.url.split("/").pop()?.split("?")[0];
  const headersList = await headers();
  const BaseUrl = siteUrl(headersList);

  if (!token) {
    return NextResponse.redirect(BaseUrl + "accounts/confirm-email/failed?message=Invalid token");
  }

  try {
    // Connect to the database
    const db = await new MongoDBClient().init();

    const throttle = await consumeThrottles(
      await db.getDb(),
      emailLinkThrottleRules("confirm-link", clientAddress(Object.fromEntries(headersList)))
    );
    if (!throttle.allowed) {
      return NextResponse.redirect(
        BaseUrl + "accounts/confirm-email/failed?message=Too many attempts. Please try again later."
      );
    }

    // Reject expired or tampered tokens (jwtVerify checks signature and `exp`)
    try {
      await jwtVerify(token, new TextEncoder().encode(process.env.JWT_SECRET));
    } catch {
      return NextResponse.redirect(
        BaseUrl + "accounts/confirm-email/failed?message=Link expired or invalid. Request a new one."
      );
    }

    const users = db.users();

    // Find the user with the confirmationToken
    const user = await users.findOne({ confirmationToken: token });

    if (!user) {
      return NextResponse.redirect(
        BaseUrl + "accounts/confirm-email/failed?message=User not found"
      );
    }

    // Was this link opened in the browser that signed up? Anyone else who has the link has proved
    // they own the inbox, but nothing about who chose the password.
    const browserSecret = (await cookies()).get(SIGNUP_COOKIE)?.value;
    const sameBrowser = secretMatches(browserSecret, (user as { signupNonceHash?: string }).signupNonceHash);

    // Both endings offer an organization the way to verification.
    const forOrganization = user.accountType === "organization" ? "for=organization" : "";

    if (!sameBrowser) {
      // Confirm the address, discard the password that came with the sign-up, and let them choose
      // their own. Nobody who signed the account up with someone else's address keeps access.
      const resetSecret = newSecret();
      await users.updateOne(
        { _id: user._id },
        {
          $set: {
            isEmailConfirmed: true,
            resetToken: hashSecret(resetSecret),
            resetTokenExpiry: Date.now() + RESET_TTL_MS,
          },
          $unset: { confirmationToken: "", signupNonceHash: "", password: "" },
        }
      );
      const response = NextResponse.redirect(
        `${BaseUrl}accounts/reset-password?token=${resetSecret}&welcome=1${forOrganization ? `&${forOrganization}` : ""}`
      );
      response.cookies.set(SIGNUP_COOKIE, "", { path: SIGNUP_COOKIE_PATH, maxAge: 0 });
      return response;
    }

    // Confirm the email
    await users.updateOne(
      { _id: user._id },
      { $set: { isEmailConfirmed: true }, $unset: { confirmationToken: "", signupNonceHash: "" } }
    );

    // The emailed link proves ownership of the address, and the cookie proves it is the same
    // browser that signed up, so start the session now. The token was just unset above, which
    // makes the link single-use.
    const userAgent = headersList.get("user-agent") || "";
    await new SocialMediaUser(user as unknown as UserSchema).setSession(
      db,
      userAgent,
      "app",
      undefined,
      setCookie,
      { ...originFromHeaders((name) => headersList.get(name)), method: "password" }
    );

    await sendConfirmationEmail(user.email, user.firstname, user.lastname, user.username);
    const response = NextResponse.redirect(
      BaseUrl + "accounts/confirm-email/success" + (forOrganization ? `?${forOrganization}` : "")
    );
    response.cookies.set(SIGNUP_COOKIE, "", { path: SIGNUP_COOKIE_PATH, maxAge: 0 });
    return response;
  } catch (error) {
    return NextResponse.redirect(
      BaseUrl + "accounts/confirm-email/failed?message=Internal server error"
    );
  }
}
