import type { NextApiRequest, NextApiResponse } from "next";

import { verifyToken } from "@/lib/auth";
import { MongoDBClient } from "@/lib/mongodb";
import { withAuthors } from "@/lib/postAuthors";
import { CLAIM_TIMEOUT_MS, pollOutlivesSchedule, validateScheduledFor } from "@/lib/scheduling";
import type { Payload, PostSchema } from "@/lib/types/type";

/**
 * The signed-in user's own scheduled posts: list them, move one to another time, or cancel it.
 * Publishing itself is done by the socket server's sweep.
 */
export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  try {
    const cookie = decodeURIComponent(req.cookies.velo_12 || "").replace(/"/g, "");
    const payload = cookie ? ((await verifyToken(cookie)) as unknown as Payload | null) : null;
    if (!payload?._id) return res.status(401).json({ message: "Unauthorized" });
    const userId = String(payload._id);

    const db = await new MongoDBClient().init();
    const posts = db.posts();

    if (req.method === "GET") {
      const rows = await posts
        .find({ UserId: userId, scheduledFor: { $exists: true }, hidden: { $ne: true } })
        .sort({ scheduledFor: 1 })
        .limit(100)
        .toArray();
      const data = await withAuthors(db, rows as unknown as PostSchema[]);
      return res.status(200).json({ data });
    }

    if (req.method !== "PATCH" && req.method !== "DELETE") {
      res.setHeader("Allow", "GET, PATCH, DELETE");
      return res.status(405).json({ message: "Method Not Allowed" });
    }

    const id = req.method === "DELETE" ? (req.query.id ?? req.body?.id) : req.body?.id;
    if (typeof id !== "string" || !id || id.length > 100) return res.status(400).json({ message: "Invalid post" });

    // Only the author's own post that has not gone live. A post being published right now is left alone.
    const staleClaim = new Date(Date.now() - CLAIM_TIMEOUT_MS).toISOString();
    const mine = {
      PostID: id,
      UserId: userId,
      scheduledFor: { $exists: true },
      $or: [{ publishing: { $exists: false } }, { publishing: { $lt: staleClaim } }],
    };

    if (req.method === "DELETE") {
      const result = await posts.deleteOne(mine);
      if (!result.deletedCount) return res.status(404).json({ message: "Scheduled post not found" });
      return res.status(200).json({ success: true });
    }

    const check = validateScheduledFor(req.body?.scheduledFor);
    if (!check.ok) return res.status(400).json({ message: check.error });
    const current = await posts.findOne(mine);
    if (!current) return res.status(404).json({ message: "Scheduled post not found" });
    if (!pollOutlivesSchedule(current.Poll as { expiresAt?: string } | undefined, check.iso)) {
      return res.status(400).json({ message: "The poll closes before the post is published." });
    }
    await posts.updateOne(mine, { $set: { scheduledFor: check.iso, TimeOfPost: check.iso } });
    return res.status(200).json({ success: true, scheduledFor: check.iso });
  } catch (error) {
    console.error("Scheduled posts error:", error);
    return res.status(500).json({ message: "Internal Server Error" });
  }
}
