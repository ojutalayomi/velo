import { ObjectId } from "mongodb";
import type { NextApiRequest, NextApiResponse } from "next";

import { pagingMeta, parsePaging } from "@/lib/apiPagination";
import { verifyToken } from "@/lib/auth";
import { acceptRequest, deleteRequest, listRequests } from "@/lib/followRequests";
import { MongoDBClient } from "@/lib/mongodb";
import { emitViaSocketServer } from "@/lib/socket";
import { Payload } from "@/lib/types/type";

const isId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{24}$/i.test(v);

/**
 * The signed-in user's incoming follow requests (they only exist for private accounts).
 *   GET  ?skip&limit                     the people waiting, newest first
 *   POST { requesterId, action }         "accept" (they now follow you) or "reject"
 */
export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ message: "Method Not Allowed" });
  }

  try {
    const cookie = decodeURIComponent(req.cookies.velo_12 || "").replace(/"/g, "");
    const payload = cookie ? ((await verifyToken(cookie).catch(() => null)) as unknown as Payload | null) : null;
    if (!payload?._id) return res.status(401).json({ message: "Unauthorized" });
    const me = String(payload._id);
    const db = await new MongoDBClient().init();

    if (req.method === "GET") {
      const { limit, skip } = parsePaging(req, { defaultLimit: 30, maxLimit: 100 });
      const rows = await listRequests(db, me, skip, limit + 1);
      const page = rows.slice(0, limit);
      const people = page.length
        ? await db
            .users()
            .find(
              { _id: { $in: page.map((row) => new ObjectId(row.requesterId)) } },
              { projection: { username: 1, name: 1, displayPicture: 1, verified: 1 } }
            )
            .toArray()
        : [];
      const byId = new Map(people.map((user) => [user._id.toString(), user]));
      const data = page.flatMap((row) => {
        const user = byId.get(row.requesterId);
        // A requester whose account is gone has nothing to approve.
        return user
          ? [{ _id: row.requesterId, username: user.username, name: user.name, displayPicture: user.displayPicture ?? "", verified: !!user.verified, time: row.time }]
          : [];
      });
      return res.status(200).json({ data, pagination: pagingMeta(skip, limit, rows.length > limit) });
    }

    const { requesterId, action } = (req.body ?? {}) as { requesterId?: unknown; action?: unknown };
    if (!isId(requesterId) || (action !== "accept" && action !== "reject")) {
      return res.status(400).json({ message: "Missing or invalid fields" });
    }

    if (action === "accept") {
      const accepted = await acceptRequest(db, requesterId, me, new Date().toISOString());
      if (!accepted) return res.status(404).json({ message: "That request is no longer there" });
      try {
        await emitViaSocketServer(me, "followRequestAccepted", { requesterId });
      } catch (e) {
        console.error("[api/follow-requests] socket accept notify failed:", e);
      }
      return res.status(200).json({ message: "Request accepted", accepted: true });
    }

    const removed = await deleteRequest(db, requesterId, me);
    if (!removed) return res.status(404).json({ message: "That request is no longer there" });
    try {
      await emitViaSocketServer(me, "followRequestRejected", { requesterId });
    } catch (e) {
      console.error("[api/follow-requests] socket reject notify failed:", e);
    }
    return res.status(200).json({ message: "Request rejected", rejected: true });
  } catch (error) {
    console.error("Error in follow requests:", error);
    return res.status(500).json({ message: "Internal Server Error" });
  }
}
