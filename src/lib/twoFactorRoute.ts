import { NextRequest, NextResponse } from "next/server";

import { getSessionUserId } from "@/lib/auth";
import { clientAddress, consumeThrottles, twoFactorThrottleRules } from "@/lib/authThrottle";
import { MongoDBClient } from "@/lib/mongodb";

/** The signed-in user, or a 401 to return. */
export async function requireUser(): Promise<{ userId: string } | { response: NextResponse }> {
  const userId = await getSessionUserId().catch(() => null);
  return userId ? { userId } : { response: NextResponse.json({ message: "Unauthorized" }, { status: 401 }) };
}

/** Counts a code attempt; a 429 to return when the account or address is over its limit. */
export async function throttleCodeAttempt(userId: string, request: NextRequest): Promise<NextResponse | null> {
  const db = await (await new MongoDBClient().init()).getDb();
  const result = await consumeThrottles(db, twoFactorThrottleRules(userId, clientAddress(Object.fromEntries(request.headers))));
  if (result.allowed) return null;
  return NextResponse.json(
    { message: "Too many attempts. Please try again later." },
    { status: 429, headers: { "Retry-After": String(result.retryAfterSeconds) } }
  );
}

export async function readBody(request: NextRequest): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

export const noStore = { "Cache-Control": "no-store" };
