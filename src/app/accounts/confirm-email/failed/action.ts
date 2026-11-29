"use server";
import { headers } from "next/headers";
import { after } from "next/server";

import { clientAddress, confirmationThrottleRules, consumeThrottles } from "@/lib/authThrottle";
import { MongoDBClient } from "@/lib/mongodb";
import { confirmationEmail } from "@/lib/email";
import { SignJWT } from "jose";

import { EMAIL_COLLATION, normalizeEmail } from "@/lib/emailRules";

export async function generateCode(data: { email: string }) {
  const raw = data?.email;
  // A server action takes whatever the caller sends; the address is used in a query and an email.
  if (typeof raw !== "string" || !raw || raw.length > 254) {
    return { message: "Enter a valid email address" };
  }
  const email = normalizeEmail(raw);

  try {
    const db = await new MongoDBClient().init();

    // Each call sends an email, so it is counted first.
    const throttle = await consumeThrottles(
      await db.getDb(),
      confirmationThrottleRules(email, clientAddress(Object.fromEntries(await headers())))
    );
    if (!throttle.allowed) {
      return { message: "Too many requests. Please try again later." };
    }

    // The same answer for every address, and the work is done after replying, so this cannot be
    // used to find out who has an account.
    after(async () => {
      try {
        const user = await db.users().findOne({ email }, { collation: EMAIL_COLLATION });
        if (!user || user.isEmailConfirmed) return;

        // Same 1-hour JWT as /api/signup so the link expires
        const secret = new TextEncoder().encode(process.env.JWT_SECRET);
        const confirmationToken = await new SignJWT({ _id: user.userId })
          .setProtectedHeader({ alg: "HS256" })
          .setExpirationTime("1h")
          .sign(secret);

        // No browser secret: whoever opens this link must choose a password, so a password that
        // someone else set when signing up with this address cannot survive.
        await db
          .users()
          .updateOne({ _id: user._id }, { $set: { confirmationToken }, $unset: { signupNonceHash: "" } });

        // Must match the route at app/accounts/confirm-email/[token]
        const base = (process.env.NEXT_PUBLIC_BASE_URL || "").replace(/\/+$/, "");
        await confirmationEmail(email, user.firstname, user.lastname, `${base}/accounts/confirm-email/${confirmationToken}`);
      } catch (error) {
        console.error("Failed to resend confirmation:", error);
      }
    });
    return { message: "If that address is waiting for confirmation, we have sent a new link." };
  } catch (error) {
    console.error(error);
    return { message: "An error occurred" };
  }
}
