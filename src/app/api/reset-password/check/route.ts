import { NextRequest, NextResponse } from "next/server";

import { hashSecret, looksLikeSecret } from "@/lib/accountTokens";
import { clientAddress, consumeThrottles, resetSubmitThrottleRules } from "@/lib/authThrottle";
import { MongoDBClient } from "@/lib/mongodb";

/**
 * Is this reset link still good? Lets the page say so before the person types a password.
 * POST /api/reset-password/check { token } -> { valid }
 * Read-only: it never spends the link (the atomic step in `../route.ts` does that). A POST, so the
 * token stays out of logs and a mail scanner fetching links does not trigger it.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const token = body && typeof body === "object" ? (body as { token?: unknown }).token : undefined;
    if (!looksLikeSecret(token)) return NextResponse.json({ valid: false });

    const db = await new MongoDBClient().init();
    // Same allowance as submitting a new password: this tells whether a token is live.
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

    const user = await db.users().findOne(
      { resetToken: hashSecret(token), resetTokenExpiry: { $gt: Date.now() } },
      { projection: { _id: 1 } }
    );
    return NextResponse.json({ valid: !!user }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Error checking reset link:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
