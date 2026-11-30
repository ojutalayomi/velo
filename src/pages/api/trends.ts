import type { NextApiRequest, NextApiResponse } from "next";

import { parseTrendLimit, TREND_EDGE_MAX_AGE_SECONDS, TREND_EDGE_STALE_SECONDS } from "@/lib/trends";
import { getTrendsSnapshot } from "@/lib/trendsServer";

export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  // Errors and rejections are never cached anywhere.
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ message: "Method Not Allowed" });
  }
  const limit = parseTrendLimit(req.query.limit);
  if (limit === null) {
    return res.status(400).json({ message: "limit must be an integer between 1 and 20" });
  }
  try {
    const snapshot = await getTrendsSnapshot();
    // Only a good answer may be shared. The window is short on purpose: the application snapshot
    // is already cached for TREND_CACHE_TTL_MS, and this adds a bounded amount on top of it.
    res.setHeader(
      "Cache-Control",
      `public, s-maxage=${TREND_EDGE_MAX_AGE_SECONDS}, stale-while-revalidate=${TREND_EDGE_STALE_SECONDS}`
    );
    return res.status(200).json({ ...snapshot, data: snapshot.data.slice(0, limit) });
  } catch (error) {
    console.error("Error loading trends:", error);
    return res.status(500).json({ message: "Internal Server Error" });
  }
}
