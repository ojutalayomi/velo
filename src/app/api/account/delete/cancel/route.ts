import { NextRequest, NextResponse } from "next/server";

import { looksLikeSecret } from "@/lib/accountTokens";
import { clientAddress, consumeThrottles, emailLinkThrottleRules } from "@/lib/authThrottle";
import { keepAccountByLink } from "@/lib/accountDeletion";
import { MongoDBClient } from "@/lib/mongodb";
import { readBody } from "@/lib/twoFactorRoute";

/** The link in the email: keep the account. POST { token }. Works signed out, and in read-only mode. */
export async function POST(request: NextRequest) {
  try {
    const { token } = await readBody(request);
    if (!looksLikeSecret(token)) {
      return NextResponse.json({ message: "This link is invalid or was already used." }, { status: 400 });
    }
    const db = await new MongoDBClient().init();
    const throttle = await consumeThrottles(
      await db.getDb(),
      emailLinkThrottleRules("keep-account-link", clientAddress(Object.fromEntries(request.headers)))
    );
    if (!throttle.allowed) {
      return NextResponse.json(
        { message: "Too many attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(throttle.retryAfterSeconds) } }
      );
    }
    const kept = await keepAccountByLink(token);
    if (!kept) {
      return NextResponse.json({ message: "This link is invalid or was already used." }, { status: 400 });
    }
    return NextResponse.json({ data: { kept: true } });
  } catch (error) {
    console.error("Keep account link error:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}
