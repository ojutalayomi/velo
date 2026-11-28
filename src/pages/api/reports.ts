import { ObjectId } from "mongodb";
import type { NextApiRequest, NextApiResponse } from "next";

import { consumeThrottles } from "@/lib/authThrottle";
import { verifyToken } from "@/lib/auth";
import { MongoDBClient } from "@/lib/mongodb";
import { canViewerReadThread, isPostHidden } from "@/lib/postAudience";
import { ReportDoc } from "@/lib/reports";
import { reportThrottleRules, validateReportBody } from "@/lib/reportRules";
import type { Payload } from "@/lib/types/type";

export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ message: "Method Not Allowed" });
  }

  try {
    const cookie = decodeURIComponent(req.cookies.velo_12 || "").replace(/"/g, "");
    const payload = cookie
      ? ((await verifyToken(cookie).catch(() => null)) as unknown as Payload | null)
      : null;
    if (!payload?._id) return res.status(401).json({ message: "Unauthorized" });
    const reporterId = String(payload._id);

    const input = validateReportBody(req.body, reporterId);
    if (!input.ok) return res.status(400).json({ message: input.error });
    const { type, targetId, reason, details } = input;

    const db = await new MongoDBClient().init();
    const mongo = await db.getDb();

    // Enough to file real reports, too little to flood the moderators' queue.
    const throttle = await consumeThrottles(mongo, reportThrottleRules(reporterId));
    if (!throttle.allowed) {
      res.setHeader("Retry-After", String(throttle.retryAfterSeconds));
      return res.status(429).json({ message: "You've sent a lot of reports. Please try again later." });
    }

    // The account a report is about comes from our own records, never from the request: the admin
    // queue shows it, and a made-up value would put an innocent person's name next to the report.
    let targetUserId: string | undefined;

    if (type === "post") {
      const post =
        (await db.posts().findOne({ PostID: targetId })) ||
        (await db.postsComments().findOne({ PostID: targetId })) ||
        (await db.postsShares().findOne({ PostID: targetId }));
      // A post you cannot read, or that is already hidden, reads as missing.
      if (!post || (await isPostHidden(db, targetId)) || !(await canViewerReadThread(db, post, reporterId))) {
        return res.status(404).json({ message: "That post is no longer available" });
      }
      if (post.UserId === reporterId) {
        return res.status(400).json({ message: "You cannot report your own post" });
      }
      targetUserId = typeof post.UserId === "string" ? post.UserId : undefined;
    } else if (type === "user") {
      const user = await db.users().findOne({ _id: new ObjectId(targetId) }, { projection: { _id: 1 } });
      if (!user) return res.status(404).json({ message: "That account no longer exists" });
      targetUserId = targetId;
    } else {
      // A group can only be reported by someone who is in it.
      const member = await db.chatParticipants().findOne({ chatId: targetId, userId: reporterId }, { projection: { _id: 1 } });
      if (!member) return res.status(403).json({ message: "You can only report a group you are in" });
      const group = await db.chats().findOne({ _id: new ObjectId(targetId), chatType: "Group" }, { projection: { _id: 1 } });
      if (!group) return res.status(404).json({ message: "That group no longer exists" });
    }

    const reports = mongo.collection<ReportDoc>("Reports");

    // One report per reporter per target.
    const existing = await reports.findOne({ reporterId, type, targetId });
    if (existing) return res.status(200).json({ message: "Already reported" });

    await reports.insertOne({
      type,
      targetId,
      targetUserId,
      reporterId,
      reason,
      details,
      status: "open",
      time: new Date().toISOString(),
    });
    return res.status(201).json({ message: "Report submitted" });
  } catch (error) {
    console.error("Report error:", error);
    return res.status(500).json({ message: "Internal Server Error" });
  }
}
