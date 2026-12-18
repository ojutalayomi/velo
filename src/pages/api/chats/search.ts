import type { NextApiRequest, NextApiResponse } from "next";

import { verifyToken } from "@/lib/auth";
import { getBlockedUserIds } from "@/lib/blocks";
import {
  buildMessageSearchFilter,
  scopeToChat,
  SEARCH_MAX_SKIP,
  SEARCH_MAX_TIME_MS,
  SEARCH_PAGE_SIZE,
  toMessageHit,
} from "@/lib/chatSearch";
import { withSenders } from "@/lib/messageSender";
import { MongoDBClient } from "@/lib/mongodb";
import { normalizeSearchQuery } from "@/lib/searchText";

/**
 * GET /api/chats/search?q=<text>&skip=<n>[&chatId=<id>]
 * Messages matching the text, newest first, across the chats the caller belongs to (and has not
 * deleted), or in just one of them with `chatId`. The browser searches what it has loaded; this
 * finds what it hasn't.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  res.setHeader("Cache-Control", "private, no-store");

  const cookie = (req.cookies.velo_12 ?? "").replace(/^"|"$/g, "");
  const payload = cookie ? ((await verifyToken(cookie)) as unknown as { _id?: string } | null) : null;
  if (!payload?._id) return res.status(401).json({ error: "Authentication required" });
  const userId = payload._id;

  const q = normalizeSearchQuery(req.query.q);
  if (!q) return res.status(400).json({ error: "Type at least 2 characters" });

  const rawSkip = parseInt(String(Array.isArray(req.query.skip) ? req.query.skip[0] : req.query.skip ?? "0"), 10);
  const skip = Number.isFinite(rawSkip) && rawSkip > 0 ? Math.min(rawSkip, SEARCH_MAX_SKIP) : 0;

  try {
    const db = await new MongoDBClient().init();
    const memberships = await db
      .chatParticipants()
      .find({ userId, deleted: { $ne: true } }, { projection: { chatId: 1 } })
      .toArray();
    const rawChatId = Array.isArray(req.query.chatId) ? req.query.chatId[0] : req.query.chatId;
    const chatIds = scopeToChat(
      memberships.map((m) => m.chatId),
      rawChatId || undefined
    );
    if (chatIds.length === 0) return res.status(200).json({ results: [], hasMore: false, nextSkip: skip });

    const blocked = await getBlockedUserIds(userId);
    const docs = await db
      .chatMessages()
      .find(buildMessageSearchFilter(chatIds, q, blocked))
      .sort({ timestamp: -1, _id: -1 })
      .skip(skip)
      .limit(SEARCH_PAGE_SIZE + 1)
      .maxTimeMS(SEARCH_MAX_TIME_MS)
      .toArray();

    const hasMore = docs.length > SEARCH_PAGE_SIZE && skip + SEARCH_PAGE_SIZE <= SEARCH_MAX_SKIP;
    const page = await withSenders(db, docs.slice(0, SEARCH_PAGE_SIZE));
    return res.status(200).json({
      results: page.map(toMessageHit),
      hasMore,
      nextSkip: skip + SEARCH_PAGE_SIZE,
    });
  } catch (error) {
    console.error("Chat search failed:", error);
    return res.status(500).json({ error: "Search failed" });
  }
}
