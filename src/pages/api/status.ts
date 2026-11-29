import type { NextApiRequest, NextApiResponse } from "next";

import { pagingMeta, DEFAULT_STATUS_LIMIT, MAX_API_LIMIT, parsePaging } from "@/lib/apiPagination";
import { verifyToken } from "@/lib/auth";
import { blockedEitherWay, DISCOVERABLE_USERS, excludeUserIds } from "@/lib/discoverableUsers";
import { MongoDBClient } from "@/lib/mongodb";

/** The avatar row never needs more than this many faces, so the list cannot be walked end to end. */
export const MAX_AVATARS = 400;

/**
 * GET /api/status: profile pictures for the avatar row. Open to visitors (the Explore page shows it),
 * so it names no one (pictures only), leaves out accounts that are unconfirmed or suspended and,
 * for a signed-in viewer, anyone they blocked or who blocked them, and stops after MAX_AVATARS.
 */
export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    return res.status(405).json({ message: "Method Not Allowed" });
  }
  try {
    const { limit: requested, skip } = parsePaging(req, {
      defaultLimit: DEFAULT_STATUS_LIMIT,
      maxLimit: MAX_API_LIMIT,
    });
    if (skip >= MAX_AVATARS) {
      return res.json({ data: [], pagination: pagingMeta(skip, requested, false) });
    }
    const pageLimit = Math.min(requested, MAX_AVATARS - skip);

    const db = await new MongoDBClient().init();

    const cookie = decodeURIComponent(req.cookies.velo_12 ?? "").replace(/"/g, "");
    const payload = cookie
      ? ((await verifyToken(cookie).catch(() => null)) as unknown as { _id?: unknown } | null)
      : null;
    const viewerId = typeof payload?._id === "string" ? payload._id : null;
    const hidden = viewerId ? await blockedEitherWay(db, viewerId) : [];

    const docs = await db
      .users()
      .find({ ...DISCOVERABLE_USERS, ...excludeUserIds(hidden) })
      .sort({ _id: 1 })
      .skip(skip)
      .limit(pageLimit + 1)
      .project({ displayPicture: 1 })
      .toArray();

    const hasMore = docs.length > pageLimit && skip + pageLimit < MAX_AVATARS;
    const statuses: string[] = docs.slice(0, pageLimit).map((user) => user.displayPicture || "");

    res.json({ data: statuses, pagination: pagingMeta(skip, pageLimit, hasMore) });
  } catch (err) {
    console.error("Error: ", err);
    res.status(500).json({ error: "Internal server error." });
  }
}
