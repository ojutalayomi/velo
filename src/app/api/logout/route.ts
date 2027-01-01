// src/app/api/logout/route.ts
import { NextRequest, NextResponse } from "next/server";
import { MongoClient, ServerApiVersion } from "mongodb";
import { cookies } from "next/headers";
import { MongoDBClient } from "@/lib/mongodb";
import { clearedSessionCookieOptions, SESSION_COOKIE } from "@/lib/sessionCookie";
import { endTeamSessions, forgetSession, rowOf, sessionKey } from "@/lib/sessions";
import { cleanToken, OWN_SESSION_COOKIE } from "@/lib/teamSession";

export async function POST(request: NextRequest) {
  try {
    const cookieStore = await cookies();
    const db = await new MongoDBClient().init();

    const tokenCollection = db.tokens();
    const token = cookieStore.get(SESSION_COOKIE)?.value;

    if (!token) {
      return NextResponse.json({ error: "No token provided" }, { status: 400 });
    }

    // Delete the token from the Tokens collection
    await tokenCollection.deleteOne(rowOf(token));
    forgetSession(token);

    // Acting as an organization: signing out signs the person out too, not back into their own account.
    const own = cleanToken(cookieStore.get(OWN_SESSION_COOKIE)?.value);
    if (own) {
      await tokenCollection.deleteOne(rowOf(own));
      forgetSession(own);
    }
    // And any organization opened from the session that just ended.
    await endTeamSessions({ parentHash: { $in: [token, own].filter(Boolean).map(sessionKey) } }).catch((error) =>
      console.error("Could not end team sessions:", error)
    );

    // Create a new response
    const response = NextResponse.json({ message: "Logged out successfully" }, { status: 200 });

    // Clear the cookie
    response.cookies.set(SESSION_COOKIE, "", clearedSessionCookieOptions());
    if (own) response.cookies.set(OWN_SESSION_COOKIE, "", clearedSessionCookieOptions());

    return response;
  } catch (error) {
    console.error("An error occurred:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
