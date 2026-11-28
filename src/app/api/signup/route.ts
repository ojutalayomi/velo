/* eslint-disable import/order */
import bcrypt from "bcrypt";
import { SignJWT } from "jose";
import { headers } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { v4 as uuidv4 } from "uuid";
import validator from "validator";

import { clientAddress, consumeThrottles, signupThrottleRules } from "@/lib/authThrottle";
import { confirmationEmail } from "@/lib/email";
import { parseSignupBody } from "@/lib/signupRules";
import { MongoDBClient } from "@/lib/mongodb";

import { ObjectId } from "mongodb";

import { SocialMediaUser } from "@/lib/class/User";
import { AccountType } from "@/lib/types/user";
import { setCookie } from "@/lib/auth";
import { isValidPassword, PASSWORD_RULE_MESSAGE } from "@/lib/passwordPolicy";

export async function POST(request: NextRequest) {
  try {
    const headersList = headers();
    const protocol = (await headersList).get("x-forwarded-proto");
    const host = (await headersList).get("host");
    const BaseUrl = `${protocol}://${host}/`;

    const input = parseSignupBody(await request.json().catch(() => null));
    if (!input) {
      return NextResponse.json({ error: "Please fill in every field" }, { status: 400 });
    }
    const time = new Date().toISOString();
    const { firstname, lastname, email, username, password, displayPicture } = input;
    const userId = uuidv4();
    const saltRounds = 10;
    const db = await new MongoDBClient().init();

    if (!validator.isEmail(email)) {
      // console.log(`Received an invalid email: ${email}`);
      return NextResponse.json({ error: "Invalid email address" }, { status: 400 });
    }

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

    if (!password || typeof password !== "string") {
      return NextResponse.json({ error: "Password is required" }, { status: 400 });
    }
    if (!isValidPassword(password)) {
      return NextResponse.json({ error: PASSWORD_RULE_MESSAGE }, { status: 400 });
    }
    // Hash the password
    const hashedPassword = await bcrypt.hash(password, saltRounds);

    const secret = new TextEncoder().encode(process.env.JWT_SECRET);
    // Generate a confirmation token
    const confirmationToken = await new SignJWT({ _id: userId })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("1h")
      .sign(secret);

    // Check if the username or email already exists in the collection
    const result = await db.users().findOne({ $or: [{ username }, { email }] });

    // If a matching document is found
    if (result) {
      if (
        result &&
        result.isEmailConfirmed &&
        result.username === username &&
        result.email === email
      ) {
        // Email is confirmed, prevent account creation

        return NextResponse.json({ error: "An account with this email already exists." }, { status: 403 });
      }

      // Check if the account has exceeded the sign-up limit
      const signUpLimitPerAccount = 5;
      if (result.signUpCount && result.signUpCount >= signUpLimitPerAccount) {
        // Return an error response indicating that sign-ups are not allowed for this account

        return NextResponse.json(
          { error: "You have been barred from creating an account. Contact support to make complaints" },
          { status: 409 }
        );
      }

      if (!result.isEmailConfirmed) {
        const updateFields = {
          firstname,
          lastname,
          name: `${firstname} ${lastname}`,
          password: hashedPassword,
          displayPicture,
          isEmailConfirmed: false, // Set to false to trigger email confirmation
          confirmationToken,
        };

        // Only update the fields that need to be changed
        await db.users().updateOne(
          { email }, // Filter to find the existing document
          { $set: updateFields, $inc: { signUpCount: 1 } }, // Increment signUpCount
          { upsert: false }
        );

        await confirmationEmail(
          email,
          firstname,
          lastname,
          BaseUrl + "accounts/confirm-email/" + confirmationToken
        );
        return NextResponse.json(
          { message: "Confirmation email sent.", requiresEmailConfirmation: true, email },
          { status: 200 }
        );
      } else {
        let error = {};
        if (result.username === username) error = "Username is not available.";

        if (result.email === email) error = "Email is not available";

        if (result.username === username && result.email === email)
          error = "Both Email and Username can't be used.";
        // console.log(error);

        return NextResponse.json({ error }, { status: 409 });
      }
    } else {
      const user = new SocialMediaUser({
        _id: new ObjectId(),
        time,
        userId,
        firstname,
        lastname,
        name: `${firstname} ${lastname}`,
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
        accountType: AccountType.HUMAN,
      });
      // Insert the new user data into the collection
      await user.storeInDB(db);

      await user.createPersonalChatForUser(db);
      // No session yet: it is issued when the user confirms their email
      // (see app/accounts/confirm-email/[token]/route.ts).

      await confirmationEmail(
        email,
        firstname,
        lastname,
        BaseUrl + "accounts/confirm-email/" + confirmationToken
      );
      return NextResponse.json(
        { message: "Confirmation email sent.", requiresEmailConfirmation: true, email },
        { status: 200 }
      );
    }
  } catch (error) {
    console.error("An error occurred:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
