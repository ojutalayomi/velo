import { ObjectId } from "mongodb";
import { NextResponse } from "next/server";

import { getSessionUserId } from "@/lib/auth";
import { SocialMediaUser } from "@/lib/class/User";
import { MongoDBClient } from "@/lib/mongodb";
import { generatePasskeyAuthenticationOptions } from "@/lib/webauthn";

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

/** POST /api/chat-lock/options: a passkey challenge to open a locked chat (signed-in user only). */
export async function POST() {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

  try {
    const db = await new MongoDBClient().init();
    const userDoc = await db.users().findOne({ _id: new ObjectId(userId) });
    const credentials = userDoc ? new SocialMediaUser(userDoc).passkeys || [] : [];
    if (!credentials.length) {
      return NextResponse.json(
        { message: "Add a passkey to your account first", code: "no_passkey" },
        { status: 409 }
      );
    }

    // Like normal passkey login, don't restrict allowCredentials; verify checks ownership.
    const options = await generatePasskeyAuthenticationOptions({ credentials: [] });
    const database = await db.getDb();
    await database.collection("passkey_challenges").insertOne({
      challenge: options.challenge,
      expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
      type: "chat-lock",
      userId,
      createdAt: new Date(),
    });
    return NextResponse.json(options);
  } catch (error) {
    console.error("Chat lock options error:", error);
    return NextResponse.json({ message: "Failed to start verification" }, { status: 500 });
  }
}
