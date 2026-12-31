/* eslint-disable import/order */
import bcrypt from "bcrypt";
import { SignJWT } from "jose";
import { headers } from "next/headers";
import { after, NextRequest, NextResponse } from "next/server";
import { v4 as uuidv4 } from "uuid";
import validator from "validator";

import { hashSecret, newSecret, signupCookie } from "@/lib/accountTokens";
import { clientAddress, consumeThrottles, signupThrottleRules } from "@/lib/authThrottle";
import { accountExistsEmail, confirmationEmail } from "@/lib/email";
import { isAllowedProfilePicture, parseSignupBody } from "@/lib/signupRules";
import { siteUrl } from "@/lib/siteUrl";
import { USERNAME_COLLATION, usernameError } from "@/lib/usernameRules";
import { MongoDBClient } from "@/lib/mongodb";

import { ObjectId } from "mongodb";

import { SocialMediaUser } from "@/lib/class/User";
import { EMAIL_COLLATION, normalizeEmail } from "@/lib/emailRules";
import { isStalePendingSignup, purgePendingSignup } from "@/lib/pendingSignups";
import { AccountType } from "@/lib/types/user";
import { isValidPassword, PASSWORD_RULE_MESSAGE } from "@/lib/passwordPolicy";

export async function POST(request: NextRequest) {
  try {
    const BaseUrl = siteUrl(await headers());

    const input = parseSignupBody(await request.json().catch(() => null));
    if (!input) {
      return NextResponse.json({ error: "Please fill in every field" }, { status: 400 });
    }
    const time = new Date().toISOString();
    const { firstname, lastname, username, password, displayPicture } = input;
    const name = `${firstname} ${lastname}`.trim();
    const accountType = input.accountType === "organization" ? AccountType.ORGANIZATION : AccountType.HUMAN;
    const email = normalizeEmail(input.email);
    const userId = uuidv4();
    const saltRounds = 10;

    if (!validator.isEmail(email)) {
      return NextResponse.json({ error: "Invalid email address" }, { status: 400 });
    }
    const nameProblem = usernameError(username);
    if (nameProblem) {
      return NextResponse.json({ error: nameProblem }, { status: 400 });
    }
    if (!isAllowedProfilePicture(displayPicture)) {
      return NextResponse.json({ error: "Invalid profile picture" }, { status: 400 });
    }
    if (!isValidPassword(password)) {
      return NextResponse.json({ error: PASSWORD_RULE_MESSAGE }, { status: 400 });
    }

    const db = await new MongoDBClient().init();

    // Counted before the password is hashed or an email is sent, so a flood costs us nothing.
    const throttle = await consumeThrottles(
      await db.getDb(),
      signupThrottleRules(email, clientAddress(Object.fromEntries(request.headers)))
    );
    if (!throttle.allowed) {
      return NextResponse.json(
        { error: "Too many sign-up attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(throttle.retryAfterSeconds) } }
      );
    }

    const hashedPassword = await bcrypt.hash(password, saltRounds);

    const secret = new TextEncoder().encode(process.env.JWT_SECRET);
    // Generate a confirmation token
    const confirmationToken = await new SignJWT({ _id: userId })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("1h")
      .sign(secret);
    const confirmationLink = BaseUrl + "accounts/confirm-email/" + confirmationToken;

    // The confirmation link only signs a person in when it is opened in the browser that signed up
    // (this secret rides along as a cookie). Anyone else who opens it, such as the owner of an
    // address someone else typed in, has to choose a password first.
    const browserSecret = newSecret();
    const signupNonceHash = hashSecret(browserSecret);

    // Usernames are public (they are profile URLs), so saying one is taken reveals nothing.
    const [byEmail, byUsername] = await Promise.all([
      db.users().findOne({ email }, { collation: EMAIL_COLLATION }),
      db.users().findOne({ username }, { collation: USERNAME_COLLATION }),
    ]);
    if (byUsername && normalizeEmail(byUsername.email) !== email) {
      // A name held by a sign-up nobody confirmed does not stay held: it is released after a day.
      if (!isStalePendingSignup(byUsername) || !(await purgePendingSignup(db, byUsername))) {
        return NextResponse.json({ error: "Username is not available." }, { status: 409 });
      }
    }

    // Whether or not the address already has an account, the caller sees the same answer, and the
    // email goes out after the response so the two cases take as long.
    const answer = () => {
      const response = NextResponse.json(
        { message: "Confirmation email sent.", requiresEmailConfirmation: true, email },
        { status: 200 }
      );
      const cookie = signupCookie(browserSecret);
      response.cookies.set(cookie.name, cookie.value, cookie.options);
      return response;
    };
    const sendLater = (job: () => Promise<unknown>) =>
      after(async () => {
        try {
          await job();
        } catch (error) {
          console.error("Failed to send sign-up email:", error);
        }
      });

    if (byEmail?.isEmailConfirmed) {
      sendLater(() => accountExistsEmail(email, byEmail.firstname, byEmail.lastname, BaseUrl + "accounts/login"));
      return answer();
    }

    if (byEmail) {
      // A sign-up that was never confirmed: the latest attempt replaces it. A new link is issued,
      // and no earlier link can still be used.
      await db.users().updateOne(
        { _id: byEmail._id },
        {
          $set: {
            firstname,
            lastname,
            username, // free, or already this account's (checked above)
            name,
            accountType,
            password: hashedPassword,
            displayPicture,
            isEmailConfirmed: false,
            confirmationToken,
            signupNonceHash,
          },
          $inc: { signUpCount: 1 },
        }
      );
    } else {
      const user = new SocialMediaUser({
        _id: new ObjectId(),
        time,
        userId,
        firstname,
        lastname,
        name,
        email,
        username,
        password: hashedPassword,
        displayPicture,
        isEmailConfirmed: false,
        confirmationToken,
        signUpCount: 1,
        verified: false,
        followers: 0,
        following: 0,
        lastUpdate: [],
        bio: "",
        coverPhoto: "",
        dob: "",
        location: "",
        noOfUpdates: 0,
        website: "",
        providers: {},
        accountType,
      });
      await user.storeInDB(db);
      await db.users().updateOne({ _id: user._id }, { $set: { signupNonceHash } });
      await user.createPersonalChatForUser(db);
    }

    // No session yet: it is issued when the user confirms their email
    // (see app/accounts/confirm-email/[token]/route.ts).
    sendLater(() => confirmationEmail(email, firstname, lastname, confirmationLink, input.accountType === "organization"));
    return answer();
  } catch (error) {
    console.error("An error occurred:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
