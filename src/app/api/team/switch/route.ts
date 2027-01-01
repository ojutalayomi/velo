import { SignJWT } from "jose";
import { ObjectId } from "mongodb";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { UAParser } from "ua-parser-js";

import { hashSecret } from "@/lib/accountTokens";
import { verifyToken } from "@/lib/auth";
import { MongoDBClient } from "@/lib/mongodb";
import { clearedSessionCookieOptions, SESSION_COOKIE, sessionCookieOptions } from "@/lib/sessionCookie";
import { originFromHeaders } from "@/lib/sessionOrigin";
import { endTeamSessions } from "@/lib/sessions";
import { teamAccess } from "@/lib/teamAccessState";
import { cleanToken, OWN_SESSION_COOKIE, readSessionToken } from "@/lib/teamSession";
import { readBody } from "@/lib/twoFactorRoute";

/**
 * POST { orgId } starts acting as an organization whose team the person is in; POST { orgId: null } goes
 * back to their own account. The person's own session is set aside in a second cookie meanwhile.
 */
export async function POST(request: NextRequest) {
  const { orgId } = await readBody(request);
  if (orgId !== null && (typeof orgId !== "string" || !ObjectId.isValid(orgId))) {
    return NextResponse.json({ message: "Invalid request" }, { status: 400 });
  }
  try {
    const jar = await cookies();
    const current = cleanToken(jar.get(SESSION_COOKIE)?.value);
    const currentClaims = await readSessionToken(current);
    // An ordinary session is the person's own; while acting as an organization it is the one set aside.
    const ownIsCurrent = currentClaims !== null && !currentClaims.actorId;
    const own = ownIsCurrent ? current : cleanToken(jar.get(OWN_SESSION_COOKIE)?.value);
    const ownClaims = await readSessionToken(own);
    const signedIn = ownClaims && !ownClaims.actorId && (await verifyToken(own));

    if (!signedIn) {
      if (currentClaims?.actorId) await endTeamSessions({ tokenHash: hashSecret(current) });
      const response = NextResponse.json({ message: "Please sign in again." }, { status: 401 });
      for (const name of [SESSION_COOKIE, OWN_SESSION_COOKIE]) response.cookies.set(name, "", clearedSessionCookieOptions());
      return response;
    }
    const actorId = ownClaims.userId;
    const secondsLeft = ownClaims.exp - Math.floor(Date.now() / 1000);
    const keep = { ...sessionCookieOptions(), maxAge: Math.max(0, secondsLeft) };

    if (orgId === null) {
      if (currentClaims?.actorId) await endTeamSessions({ tokenHash: hashSecret(current) });
      const response = NextResponse.json({ ok: true });
      response.cookies.set(SESSION_COOKIE, own, keep);
      response.cookies.set(OWN_SESSION_COOKIE, "", clearedSessionCookieOptions());
      return response;
    }

    if (!(await teamAccess(orgId, actorId, { fresh: true }))) {
      return NextResponse.json({ message: "You can't use this account right now." }, { status: 403 });
    }
    // Ends when the person's own sign-in does, never later.
    const token = await new SignJWT({ _id: orgId, by: actorId, jti: new ObjectId().toString() })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime(ownClaims.exp)
      .sign(new TextEncoder().encode(process.env.JWT_SECRET));
    const db = await new MongoDBClient().init();
    const origin = originFromHeaders((name) => request.headers.get(name));
    await db.tokens().insertOne({
      _id: new ObjectId(),
      userId: orgId,
      actorId,
      parentHash: hashSecret(own),
      tokenHash: hashSecret(token),
      deviceInfo: new UAParser(request.headers.get("user-agent") || "").getResult(),
      createdAt: new Date().toISOString(),
      expiresAt: new Date(ownClaims.exp * 1000).toISOString(),
      ...origin,
      method: "team",
    });
    if (currentClaims?.actorId) await endTeamSessions({ tokenHash: hashSecret(current) });
    const response = NextResponse.json({ ok: true });
    response.cookies.set(SESSION_COOKIE, token, keep);
    response.cookies.set(OWN_SESSION_COOKIE, own, keep);
    return response;
  } catch (error) {
    console.error("Could not switch account:", error);
    return NextResponse.json({ message: "Could not switch account. Try again." }, { status: 500 });
  }
}
