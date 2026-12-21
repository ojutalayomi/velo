import { ObjectId } from "mongodb";
import { headers } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

import { setCookie } from "@/lib/auth";
import { SocialMediaUser, UserSchema } from "@/lib/class/User";
import { MongoDBClient } from "@/lib/mongodb";
import { originFromHeaders } from "@/lib/sessionOrigin";
import { sendSignInAlert } from "@/lib/signInAlert";
import { AccountSuspendedError, SUSPENDED_MESSAGE } from "@/lib/suspension";
import { verifySecondFactor } from "@/lib/twoFactor";
import { readLoginChallenge } from "@/lib/twoFactorChallenge";
import { readBody, throttleCodeAttempt } from "@/lib/twoFactorRoute";

/**
 * The second step of a password sign-in: the challenge from `POST /api/user` plus a code from the
 * app (or a recovery code). Only here does the session start.
 */
export async function POST(request: NextRequest) {
  try {
    const { challenge, code } = await readBody(request);
    const userId = await readLoginChallenge(challenge);
    if (!userId || !ObjectId.isValid(userId)) {
      return NextResponse.json({ error: "Your sign-in timed out. Enter your password again." , code: "challenge_expired" }, { status: 401 });
    }

    const limited = await throttleCodeAttempt(userId, request);
    if (limited) return limited;

    const second = await verifySecondFactor(userId, code);
    if (!second.ok) return NextResponse.json({ error: "That code isn't right. Try again." }, { status: 401 });

    const db = await new MongoDBClient().init();
    const doc = await db.users().findOne({ _id: new ObjectId(userId) });
    if (!doc) return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
    const user = new SocialMediaUser(doc as unknown as UserSchema);

    await db.users().updateOne({ _id: doc._id }, { $set: { lastLogin: new Date().toISOString() } });

    const requestHeaders = await headers();
    const userAgent = requestHeaders.get("user-agent") || "";
    const origin = originFromHeaders((name) => requestHeaders.get(name));
    await user.setSession(db, userAgent, "app", undefined, setCookie, { ...origin, method: "password_2fa" });
    await sendSignInAlert(user, { userAgent, origin, method: "password_2fa" });

    return NextResponse.json(user.getClientSafeData());
  } catch (error) {
    if (error instanceof AccountSuspendedError) {
      return NextResponse.json({ error: SUSPENDED_MESSAGE, code: "suspended" }, { status: 403 });
    }
    console.error("2FA sign-in error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
