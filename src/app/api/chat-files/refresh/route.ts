import { NextResponse } from "next/server";

import { getSessionUserId } from "@/lib/auth";
import { parseRefreshRequest, refreshChatFileLinks } from "@/lib/chatFileRefresh";
import { MongoDBClient } from "@/lib/mongodb";

/** Fresh signed links for the files of messages the caller can read (their cached copy went stale). */
export async function POST(request: Request) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

  const ids = parseRefreshRequest(await request.json().catch(() => null));
  if (!ids) return NextResponse.json({ message: "Send up to 50 message ids" }, { status: 400 });

  const db = await new MongoDBClient().init();
  const links = await refreshChatFileLinks(db as never, userId, ids);
  return NextResponse.json({ links }, { headers: { "Cache-Control": "private, no-store" } });
}
