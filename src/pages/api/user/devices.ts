import { ObjectId } from "mongodb";
import type { NextApiRequest, NextApiResponse } from "next";

import { verifyToken } from "@/lib/auth";
import { MongoDBClient } from "@/lib/mongodb";
import { sendSecurityNotice } from "@/lib/securityNotice";
import { originFromNodeHeaders } from "@/lib/sessionOrigin";
import { closeUserSockets } from "@/lib/socket";
import { endTeamSessions, forgetSessionRow, isRowOf, revokeUserSessions, rowKey } from "@/lib/sessions";
import type { Payload } from "@/lib/types/type";

export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  const rawCookie = req.cookies.velo_12;
  const cookie = rawCookie ? decodeURIComponent(rawCookie).replace(/"/g, "") : "";

  let payload: Payload | null = null;
  try {
    payload = cookie ? ((await verifyToken(cookie)) as unknown as Payload) : null;
  } catch {
    // invalid token
  }

  if (!payload?._id) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  const db = await new MongoDBClient().init();

  // ── GET: list all sessions ──────────────────────────────────────────────────
  if (req.method === "GET") {
    const allTokens = await db
      .tokens()
      .find({ userId: payload._id })
      .sort({ createdAt: -1 })
      .toArray();

    // Sessions of team members, for an organization: say whose they are.
    const memberIds = [...new Set(allTokens.flatMap((row) => (row.actorId ? [row.actorId] : [])))];
    const members = memberIds.length
      ? await db.users().find({ _id: { $in: memberIds.map((id) => new ObjectId(id)) } }, { projection: { username: 1 } }).toArray()
      : [];
    const names = new Map(members.map((user) => [String(user._id), user.username]));

    // Never send the token or its hash to the browser.
    const devices = allTokens.map(({ token, tokenHash, parentHash: _parent, actorId, _id, ...rest }) => ({
      ...rest,
      ...(actorId ? { teamMember: names.get(actorId) ?? "team member" } : {}),
      id: _id.toString(),
      isCurrent: isRowOf({ token, tokenHash }, cookie),
    }));

    return res.status(200).json({ data: devices });
  }

  // ── DELETE: revoke a session ────────────────────────────────────────────────
  if (req.method === "DELETE") {
    const { tokenId, all } = (req.body ?? {}) as { tokenId?: unknown; all?: unknown };

    // "Sign out of every other device": the one making the request stays signed in.
    if (all === true) {
      const ended = await revokeUserSessions(payload._id, { exceptToken: cookie });
      await sendSecurityNotice(payload._id, "sessions_ended", {
        userAgent: String(req.headers["user-agent"] || ""),
        origin: originFromNodeHeaders(req.headers, req.socket?.remoteAddress),
      });
      return res.status(200).json({ message: "Signed out of other devices", ended });
    }

    if (typeof tokenId !== "string" || !tokenId) {
      return res.status(400).json({ message: "tokenId is required" });
    }

    let objectId: ObjectId;
    try {
      objectId = new ObjectId(tokenId);
    } catch {
      return res.status(400).json({ message: "Invalid tokenId" });
    }

    const target = await db.tokens().findOne({ _id: objectId, userId: payload._id });

    if (!target) {
      return res.status(404).json({ message: "Session not found" });
    }

    if (isRowOf(target, cookie)) {
      return res.status(400).json({ message: "Cannot remove the current session" });
    }

    await db.tokens().deleteOne({ _id: objectId });
    forgetSessionRow(target);
    // Organizations opened from that device end with it.
    await endTeamSessions({ parentHash: rowKey(target) }).catch((error) => console.error("Could not end team sessions:", error));
    // Best effort: the session is gone, so this device cannot open a new connection either way.
    await closeUserSockets(payload._id, { sid: rowKey(target) });
    return res.status(200).json({ message: "Session removed" });
  }

  return res.status(405).json({ message: "Method Not Allowed" });
}
