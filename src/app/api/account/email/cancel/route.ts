import { NextRequest, NextResponse } from "next/server";

import { looksLikeSecret } from "@/lib/accountTokens";
import { clientAddress, consumeThrottles, emailLinkThrottleRules } from "@/lib/authThrottle";
import { cancelEmailChange } from "@/lib/emailChange";
import { MongoDBClient } from "@/lib/mongodb";
import { readBody } from "@/lib/twoFactorRoute";

/** The old address saying "this wasn't me": POST { token }. Works signed out, and in read-only mode. */
export async function POST(request: NextRequest) {
  try {
    const { token } = await readBody(request);
    if (!looksLikeSecret(token)) {
      return NextResponse.json({ message: "This link is invalid or was already used." }, { status: 400 });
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
    const result = await cancelEmailChange(token);
    if (!result.ok) {
      return NextResponse.json({ message: "This link is invalid or was already used." }, { status: 400 });
    }
    return NextResponse.json({ data: { cancelled: true } });
  } catch (error) {
    console.error("Email change cancel-link error:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}
