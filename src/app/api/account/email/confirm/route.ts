import { headers } from "next/headers";
import { after, NextRequest, NextResponse } from "next/server";

import { looksLikeSecret } from "@/lib/accountTokens";
import { clientAddress, consumeThrottles, emailLinkThrottleRules } from "@/lib/authThrottle";
import { confirmEmailChange } from "@/lib/emailChange";
import { emailChangeHeldMail } from "@/lib/emailChangeMail";
import { EMAIL_CHANGES_OFF_MESSAGE } from "@/lib/emailChangeRules";
import { MongoDBClient } from "@/lib/mongodb";
import { siteUrl } from "@/lib/siteUrl";
import { readBody } from "@/lib/twoFactorRoute";

/**
 * The new address confirming: POST { token }. This starts the 24-hour hold; the account changes when it is over. A POST from the page (not a GET), so a mail scanner
 * that opens links cannot apply the change. Works signed out: the link itself proves the inbox.
 */
export async function POST(request: NextRequest) {
  try {
    const { token } = await readBody(request);
    if (!looksLikeSecret(token)) {
      return NextResponse.json({ message: "This link is invalid or has expired." }, { status: 400 });
    }

    const db = await new MongoDBClient().init();
    const throttle = await consumeThrottles(
      await db.getDb(),
      emailLinkThrottleRules("email-change-link", clientAddress(Object.fromEntries(request.headers)))
    );
    if (!throttle.allowed) {
      return NextResponse.json(
        { message: "Too many attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(throttle.retryAfterSeconds) } }
      );
    }

    const result = await confirmEmailChange(token);
    if (!result.ok) {
      if (result.reason === "disabled") {
        return NextResponse.json({ message: EMAIL_CHANGES_OFF_MESSAGE, code: "email_change_off" }, { status: 403 });
      }
      if (result.reason === "taken") {
        return NextResponse.json({ message: "That address can't be used. Ask for a change again with another one." }, { status: 409 });
      }
      return NextResponse.json({ message: "This link is invalid or has expired." }, { status: 400 });
    }

    const base = siteUrl(await headers());
    after(async () => {
      try {
        await emailChangeHeldMail(
          result.oldEmail,
          result,
          result.newEmail,
          result.applyAt,
          `${base}accounts/cancel-email-change?token=${result.cancelSecret}`
        );
      } catch (error) {
        console.error("Failed to send the email-change hold notice:", error);
      }
    });
    return NextResponse.json({ data: { email: result.newEmail, applyAt: result.applyAt } });
  } catch (error) {
    console.error("Email change confirm error:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}
