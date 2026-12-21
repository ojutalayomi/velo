import bcrypt from "bcrypt";
import { NextRequest, NextResponse } from "next/server";

import { hashSecret, looksLikeSecret } from "@/lib/accountTokens";
import { clientAddress, consumeThrottles, resetSubmitThrottleRules } from "@/lib/authThrottle";
import { MongoDBClient } from "@/lib/mongodb";
import { requestInfo, sendSecurityNotice } from "@/lib/securityNotice";
import { revokeUserSessions } from "@/lib/sessions";
import { isValidPassword, PASSWORD_RULE_MESSAGE } from "@/lib/passwordPolicy";

const INVALID_LINK = "This reset link is invalid or has expired. Request a new one.";

/**
 * Choose a new password with a reset link
 * POST /api/reset-password { token, password }
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const { token, password } = (body && typeof body === "object" ? body : {}) as {
      token?: unknown;
      password?: unknown;
    };

    if (!looksLikeSecret(token)) {
      return NextResponse.json({ error: INVALID_LINK }, { status: 400 });
    }
    if (typeof password !== "string" || password.length > 256 || !isValidPassword(password)) {
      return NextResponse.json({ error: PASSWORD_RULE_MESSAGE }, { status: 400 });
    }

    const db = await new MongoDBClient().init();
    const throttle = await consumeThrottles(
      await db.getDb(),
      resetSubmitThrottleRules(clientAddress(Object.fromEntries(request.headers)))
    );
    if (!throttle.allowed) {
      return NextResponse.json(
        { error: "Too many attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(throttle.retryAfterSeconds) } }
      );
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    // One atomic step: only one request can spend the link, and an expired one matches nothing.
    // Reaching this link proves the inbox is theirs, so the address counts as confirmed, and any
    // pending sign-up secrets are dropped.
    const user = await db.users().findOneAndUpdate(
      { resetToken: hashSecret(token), resetTokenExpiry: { $gt: Date.now() } },
      {
        $set: {
          password: hashedPassword,
          isEmailConfirmed: true,
          password_reset_time: new Date().toISOString(),
        },
        $unset: { resetToken: "", resetTokenExpiry: "", confirmationToken: "", signupNonceHash: "" },
      }
    );
    if (!user) {
      return NextResponse.json({ error: INVALID_LINK }, { status: 400 });
    }

    await sendSecurityNotice(String(user._id), "password_changed", requestInfo(request.headers));

    // Whoever held the old password, or a stolen session, is signed out everywhere. If this fails
    // the new password still stands, but the person must hear that the sessions are not closed.
    try {
      await revokeUserSessions(String(user._id));
    } catch (error) {
      console.error("Password reset could not end the user's sessions:", error);
      return NextResponse.json(
        { error: "Your password was changed, but we could not sign you out of your other devices. Use 'Sign out of other devices' in your account settings." },
        { status: 500 }
      );
    }

    return NextResponse.json({ message: "Your password has been changed. You can sign in now." });
  } catch (error) {
    console.error("Error resetting password:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
