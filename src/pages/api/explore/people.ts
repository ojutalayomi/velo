import type { NextApiRequest, NextApiResponse } from "next";

import { pagingMeta, parsePaging } from "@/lib/apiPagination";
import { verifyToken } from "@/lib/auth";
import { SocialMediaUser, UserSchema } from "@/lib/class/User";
import { suggestPeople } from "@/lib/explorePeople";
import { getRequestedIds } from "@/lib/followRequests";
import { MongoDBClient } from "@/lib/mongodb";
import { redactPrivateRow } from "@/lib/privateAccounts";
import type { Payload } from "@/lib/types/type";

/**
 * GET /api/explore/people — suggested accounts: most-followed users the viewer
 * does not follow yet, excluding themselves and anyone blocked in either direction.
 */
export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    return res.status(405).json({ message: "Method Not Allowed" });
  }

  try {
    const rawCookie = req.cookies.velo_12;
    const cookie = rawCookie ? decodeURIComponent(rawCookie).replace(/"/g, "") : "";
    const payload = cookie
      ? ((await verifyToken(cookie).catch(() => null)) as unknown as Payload | null)
      : null;

    const { limit, skip } = parsePaging(req, { defaultLimit: 12, maxLimit: 30 });
    const db = await new MongoDBClient().init();

    const { users, hasMore } = await suggestPeople(db, payload?._id ? String(payload._id) : null, skip, limit);

    const requested = await getRequestedIds(db, payload?._id ? String(payload._id) : undefined, users.map((user) => String(user._id)));
    const data = users.map((user) => {
      const safe = new SocialMediaUser(user as unknown as UserSchema).getClientSafeData();
      safe.isFollowing = false;
      // Suggestions are people the viewer doesn't follow, so a private account shows only who it is.
      return redactPrivateRow({ ...safe, isRequested: requested.has(String(user._id)) }, payload?._id ? String(payload._id) : undefined, false);
    });

    return res.status(200).json({ data, pagination: pagingMeta(skip, limit, hasMore) });
  } catch (error) {
    console.error("Error fetching explore people:", error);
    return res.status(500).json({ message: "Internal Server Error" });
  }
}
