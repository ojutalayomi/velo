import type { NextApiRequest, NextApiResponse } from "next";

import { verifyToken } from "@/lib/auth";
import { loadWindowAround } from "@/lib/chatMessageWindow";
import { isChatMember } from "@/lib/chatMembership";
import { MongoDBClient } from "@/lib/mongodb";

/**
 * GET /api/chats/messages?chatId=<id>&around=<messageId>
 * The messages around one message, for opening a chat at a search result. Members only.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  res.setHeader("Cache-Control", "private, no-store");

  const cookie = (req.cookies.velo_12 ?? "").replace(/^"|"$/g, "");
  const payload = cookie ? ((await verifyToken(cookie)) as unknown as { _id?: string } | null) : null;
  if (!payload?._id) return res.status(401).json({ error: "Authentication required" });

  const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";
  const chatId = one(req.query.chatId);
  const around = one(req.query.around);
  if (!chatId || !around) return res.status(400).json({ error: "chatId and around are required" });

  try {
    const db = await new MongoDBClient().init();
    if (!(await isChatMember(db, chatId, payload._id))) {
      return res.status(403).json({ error: "Not a member of this chat" });
    }
    const messages = await loadWindowAround(db, chatId, around);
    if (!messages) return res.status(404).json({ error: "Message not found" });
    return res.status(200).json({ messages });
  } catch (error) {
    console.error("Loading messages around one failed:", error);
    return res.status(500).json({ error: "Could not load messages" });
  }
}
