import { NextResponse } from "next/server";

import { getSessionUserId } from "@/lib/auth";
import { MongoDBClient } from "@/lib/mongodb";
import { mayReadChats } from "@/lib/teamAccessState";
import { getUnreadCount } from "@/lib/notifications";
import { createSingleFlight } from "@/lib/ttlCache";

/** A tab storm or a reconnect asks for the same user's count many times at once; ask the database once. */
const oneAtATime = createSingleFlight<number>();

/** Personal data: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" } as const;

async function countFor(userId: string, db: MongoDBClient) {
  const chats = await mayReadChats(userId);
  return oneAtATime(`${userId}:${chats}`, () => getUnreadCount(db, userId, chats));
}

export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401, headers: PRIVATE });
  }

  try {
    const db = await new MongoDBClient().init();
    const unreadCount = await countFor(userId, db);
    return NextResponse.json({ unreadCount }, { headers: PRIVATE });
  } catch (error) {
    console.error("[api/notifications/unread-count] GET failed:", error);
    return NextResponse.json({ message: "Failed to load unread count" }, { status: 500, headers: PRIVATE });
  }
}
