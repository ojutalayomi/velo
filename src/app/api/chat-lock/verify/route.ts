import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import { ObjectId } from "mongodb";
import { NextRequest, NextResponse } from "next/server";

import { getSessionUserId } from "@/lib/auth";
import { SocialMediaUser } from "@/lib/class/User";
import { MongoDBClient } from "@/lib/mongodb";
import { verifyPasskeyAuthentication } from "@/lib/webauthn";

/**
 * POST /api/chat-lock/verify: checks the passkey. Which chats are locked is kept on the device,
 * so there is nothing to set here: the page opens the chat when this says `verified`.
 */
export async function POST(request: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

  try {
    const { response } = (await request.json()) as { response: AuthenticationResponseJSON };
    if (!response?.id) return NextResponse.json({ message: "Invalid request" }, { status: 400 });

    const db = await new MongoDBClient().init();
    const userDoc = await db.users().findOne({ _id: new ObjectId(userId) });
    const credential = userDoc
      ? new SocialMediaUser(userDoc).passkeys?.find((c) => c.id === response.id)
      : undefined;
    // The passkey must belong to this user, not just any user.
    if (!userDoc || !credential) {
      return NextResponse.json({ message: "Verification failed" }, { status: 400 });
    }

    let challenge: string;
    try {
      const clientData = JSON.parse(
        Buffer.from(response.response.clientDataJSON, "base64url").toString("utf8")
      ) as { challenge?: string };
      if (!clientData.challenge) throw new Error("missing");
      challenge = clientData.challenge;
    } catch {
      return NextResponse.json({ message: "Invalid request" }, { status: 400 });
    }

    const challenges = (await db.getDb()).collection<{
      challenge: string;
      expiresAt: Date;
      type: string;
      userId: string;
    }>("passkey_challenges");
    const stored = await challenges.findOne({
      type: "chat-lock",
      userId,
      challenge,
      expiresAt: { $gt: new Date() },
    });
    if (!stored) return NextResponse.json({ message: "Challenge expired, try again" }, { status: 400 });
    const consumed = await challenges.deleteOne({ _id: stored._id });
    if (consumed.deletedCount !== 1) {
      return NextResponse.json({ message: "Challenge already used" }, { status: 400 });
    }

    let verified = false;
    try {
      const v = await verifyPasskeyAuthentication({
        response,
        expectedChallenge: stored.challenge,
        credential,
      });
      verified = v.verified;
      if (verified) {
        await db.users().updateOne(
          { _id: userDoc._id, "passkeys.id": credential.id },
          {
            $set: {
              "passkeys.$.counter": v.authenticationInfo.newCounter,
              "passkeys.$.lastUsedAt": new Date().toISOString(),
            },
          }
        );
      }
    } catch (err) {
      console.error("Chat lock passkey rejected:", err);
    }
    if (!verified) return NextResponse.json({ message: "Verification failed" }, { status: 400 });
    return NextResponse.json({ verified: true });
  } catch (error) {
    console.error("Chat lock verify error:", error);
    return NextResponse.json({ message: "Failed to verify" }, { status: 500 });
  }
}
