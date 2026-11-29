import NextAuth from "next-auth";
import { NextRequest, NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { clientAddress, consumeThrottles, oauthThrottleRules } from "@/lib/authThrottle";
import { MongoDBClient } from "@/lib/mongodb";
import { isOAuthFlowRequest } from "@/lib/oauthRoutes";

const nextAuth = NextAuth(authOptions);

async function handler(request: NextRequest, context: unknown) {
  if (isOAuthFlowRequest(request.method, request.nextUrl.pathname)) {
    const db = await new MongoDBClient().init();
    const throttle = await consumeThrottles(
      await db.getDb(),
      oauthThrottleRules(clientAddress(Object.fromEntries(request.headers)))
    );
    if (!throttle.allowed) {
      return NextResponse.json(
        { error: "Too many attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(throttle.retryAfterSeconds) } }
      );
    }
  }
  return (nextAuth as (req: NextRequest, ctx: unknown) => Promise<Response>)(request, context);
}

export { handler as GET, handler as POST };
