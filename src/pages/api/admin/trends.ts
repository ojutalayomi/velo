import type { NextApiRequest, NextApiResponse } from "next";

import { logAdminAction, requireAdmin } from "@/lib/admin";
import {
  hiddenKeyFor,
  hideTrendTerm,
  listHiddenTrends,
  parseHideReason,
  parseHideTerm,
  unhideTrendKey,
} from "@/lib/hiddenTrends";
import { MongoDBClient } from "@/lib/mongodb";
import { TREND_BASELINE_MIN_DAYS, TREND_BASELINE_MIN_POSTS } from "@/lib/trendRanking";
import { getTrendsSnapshot } from "@/lib/trendsServer";
import { trendKind } from "@/lib/trends";
import { topicKey } from "@/lib/trendTopics";

/**
 * Admin control over what appears in Trending. Hiding a word, phrase or hashtag keeps it (and
 * anything that contains it as a separate word) off the public list for everyone. The instance
 * that handled the change forgets at once; other instances (30 s) and the CDN (2 min) catch up on
 * their own short timers, and a browser may keep a copy it already holds for a few minutes more:
 * "within a few minutes", at worst about seven. Every change is written to the audit log.
 */
export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;
  res.setHeader("Cache-Control", "no-store");

  try {
    const db = await new MongoDBClient().init();
    const hiddenTrends = db.hiddenTrends();

    if (req.method === "GET") {
      const [snapshot, hidden] = await Promise.all([getTrendsSnapshot(), listHiddenTrends(hiddenTrends)]);
      const keys = new Set(hidden.map((row) => row._id));
      return res.status(200).json({
        data: {
          // Everything that qualifies, hidden or not, so an admin can see and undo their own work.
          // `hiddenKey` is the entry that hides it: the trend's own, or a word inside it.
          trending: snapshot.data.map((trend) => ({
            tag: trend.tag,
            kind: trendKind(trend),
            postCount: trend.postCount,
            authorCount: trend.authorCount,
            key: topicKey(trend.tag),
            hiddenKey: hiddenKeyFor(trend, keys) ?? null,
          })),
          hidden: hidden.map((row) => ({
            key: row._id,
            term: row.term,
            reason: row.reason,
            hiddenBy: row.hiddenBy,
            hiddenAt: row.hiddenAt,
          })),
          generatedAt: snapshot.generatedAt,
          inference: {
            ...snapshot.inference,
            minDays: TREND_BASELINE_MIN_DAYS,
            minPosts: TREND_BASELINE_MIN_POSTS,
          },
        },
      });
    }

    if (req.method === "POST") {
      const parsed = parseHideTerm(req.body?.term);
      if ("error" in parsed) return res.status(400).json({ message: parsed.error });
      const reason = parseHideReason(req.body?.reason);
      if (typeof reason === "object") return res.status(400).json({ message: reason.error });

      const outcome = await hideTrendTerm(hiddenTrends, { ...parsed, reason, adminId: admin._id });
      if (outcome === "full") {
        return res.status(409).json({ message: "Too many hidden terms. Show some again first." });
      }
      if (outcome === "already") {
        return res.status(200).json({ data: { key: parsed.key, term: parsed.term, already: true } });
      }
      await logAdminAction({
        adminId: admin._id,
        action: "trend_hide",
        targetId: parsed.key,
        details: { title: parsed.term, ...(reason && { reason }) },
      });
      return res.status(201).json({ data: { key: parsed.key, term: parsed.term } });
    }

    if (req.method === "DELETE") {
      const key = req.body?.key;
      if (typeof key !== "string" || !key || key.length > 200) {
        return res.status(400).json({ message: "Invalid request" });
      }
      const row = await hiddenTrends.findOne({ _id: key });
      if (!row || !(await unhideTrendKey(hiddenTrends, key))) {
        return res.status(404).json({ message: "That term is not hidden" });
      }
      await logAdminAction({
        adminId: admin._id,
        action: "trend_unhide",
        targetId: key,
        details: { title: row.term },
      });
      return res.status(200).json({ data: { key } });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ message: "Method Not Allowed" });
  } catch (error) {
    console.error("Admin trends error:", error);
    return res.status(500).json({ message: "Internal Server Error" });
  }
}
