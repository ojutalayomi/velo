import { headers } from "next/headers";
import { after, NextRequest, NextResponse } from "next/server";
import validator from "validator";

import { hashSecret, newSecret, RESET_TTL_MS } from "@/lib/accountTokens";
import { clientAddress, consumeThrottles, resetRequestThrottleRules } from "@/lib/authThrottle";
import { passwordResetEmail } from "@/lib/email";
import { applyDueEmailChanges } from "@/lib/emailChange";
import { EMAIL_COLLATION, normalizeEmail } from "@/lib/emailRules";
import { MongoDBClient } from "@/lib/mongodb";
import { siteUrl } from "@/lib/siteUrl";

/** The same answer whether or not the address has an account. */
const ANSWER = { message: "If an account uses that email, we have sent a link to reset the password." };

/**
 * Ask for a password reset link
 * POST /api/forgot-password { email }
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const raw = body && typeof body === "object" ? (body as { email?: unknown }).email : undefined;
    const email = typeof raw === "string" ? normalizeEmail(raw) : "";
    if (!email || email.length > 254 || !validator.isEmail(email)) {
      return NextResponse.json({ error: "Enter a valid email address" }, { status: 400 });
    }

    const db = await new MongoDBClient().init();
    const throttle = await consumeThrottles(
      await db.getDb(),
      resetRequestThrottleRules(email, clientAddress(Object.fromEntries(request.headers)))
    );
    if (!throttle.allowed) {
      return NextResponse.json(
        { error: "Too many requests. Please try again later." },
        { status: 429, headers: { "Retry-After": String(throttle.retryAfterSeconds) } }
      );
    }

    const base = siteUrl(await headers());

    // After the response is sent, so an address with no account is not quicker to answer.
    after(async () => {
      try {
        await applyDueEmailChanges({ email });
        const user = await db.users().findOne({ email }, { collation: EMAIL_COLLATION });
        // Only an address that has been confirmed: nobody can use a link to take over an unconfirmed sign-up.
        if (!user || !user.isEmailConfirmed) return;

        const secret = newSecret();
        await db.users().updateOne(
          { _id: user._id },
          { $set: { resetToken: hashSecret(secret), resetTokenExpiry: Date.now() + RESET_TTL_MS } }
        );
        await passwordResetEmail(
          email,
          user.firstname,
          user.lastname,
          `${base}accounts/reset-password?token=${secret}`
        );
      } catch (error) {
        console.error("Failed to send password reset email:", error);
      }
    });

    return NextResponse.json(ANSWER);
  } catch (error) {
    console.error("Error requesting password reset:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
