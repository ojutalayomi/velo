import { ObjectId } from "mongodb";
import { NextRequest, NextResponse } from "next/server";

import { createDeletionCode } from "@/lib/accountDeletion";
import { deletionCodeMail } from "@/lib/accountDeletionMail";
import { deletionBlocker, deletionProof } from "@/lib/accountDeletionRules";
import { accountDeletionThrottleRules, clientAddress, consumeThrottles } from "@/lib/authThrottle";
import { MongoDBClient } from "@/lib/mongodb";
import { requireUser } from "@/lib/twoFactorRoute";

/** Emails the code that confirms a deletion, to an account that has no password to ask for. */
export async function POST(request: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  try {
    const db = await new MongoDBClient().init();
    const user = ObjectId.isValid(auth.userId) ? await db.users().findOne({ _id: new ObjectId(auth.userId) }) : null;
    if (!user) return NextResponse.json({ message: "User not found" }, { status: 404 });
    if (deletionBlocker(user) || deletionProof(user) !== "code") {
      return NextResponse.json({ message: "This account doesn't use an emailed code." }, { status: 409 });
    }
    const throttle = await consumeThrottles(
      await db.getDb(),
      accountDeletionThrottleRules("code", auth.userId, clientAddress(Object.fromEntries(request.headers)))
    );
    if (!throttle.allowed) {
      return NextResponse.json(
        { message: "Too many codes. Please try again later." },
        { status: 429, headers: { "Retry-After": String(throttle.retryAfterSeconds) } }
      );
    }
    await deletionCodeMail(user.email, user, await createDeletionCode(auth.userId));
    return NextResponse.json({ data: { sent: true } });
  } catch (error) {
    console.error("Account deletion code error:", error);
    return NextResponse.json({ message: "Could not send the code. Please try again." }, { status: 500 });
  }
}
