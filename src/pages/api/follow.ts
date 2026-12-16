import { ObjectId } from "mongodb";
import type { NextApiRequest, NextApiResponse } from "next";

import { verifyToken } from "@/lib/auth";
import { validateFollowRequest } from "@/lib/followRules";
import { createRequest, deleteRequest } from "@/lib/followRequests";
import { removeFollow } from "@/lib/follows";
import { MongoDBClient } from "@/lib/mongodb";
import { emitViaSocketServer } from "@/lib/socket";
import { Payload } from "@/lib/types/type";

const projection = { _id: 1, username: 1, profilePicture: 1, followers: 1, following: 1, isPrivate: 1 };

export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ message: "Method Not Allowed" });
  }

  // Extract follow action early for use in catch block
  let follow: boolean | undefined;

  try {
    // Authentication
    const cookie = decodeURIComponent(req.cookies.velo_12 || "").replace(/"/g, "");
    const payload = cookie
      ? ((await verifyToken(cookie).catch(() => null)) as unknown as Payload | null)
      : null;
    if (!payload?._id) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    // Request validation and authorization: real ids, the caller is the follower, not yourself.
    const request = validateFollowRequest(req.body, String(payload._id));
    if (!request.ok) {
      return res.status(request.status).json({ message: request.error });
    }
    const { followerId, followedId } = request;
    follow = request.follow;
    // The server's clock decides when it happened; a client-supplied time is never stored.
    const time = new Date().toISOString();

    const db = await new MongoDBClient().init();
    const followers = db.followers();
    const users = db.users();

    if (follow) {
      // Following needs a real account, and nobody may follow across a block in either direction.
      // One message for both, so it doesn't say who blocked whom.
      const target = await users.findOne({ _id: new ObjectId(followedId) }, { projection });
      if (!target) {
        return res.status(404).json({ message: "User not found" });
      }
      const blocked = await db.blockedUsers().findOne(
        {
          $or: [
            { blockerId: followerId, blockedId: followedId },
            { blockerId: followedId, blockedId: followerId },
          ],
        },
        { projection: { _id: 1 } }
      );
      if (blocked) {
        return res.status(403).json({ message: "You can't follow this account" });
      }

      // A private account decides who follows it: this becomes a request, not a follow. Someone who
      // already follows (before the account went private) stays a follower.
      if (target.isPrivate) {
        const alreadyFollowing = await followers.findOne({ followerId, followedId }, { projection: { _id: 1 } });
        if (!alreadyFollowing) {
          const created = await createRequest(db, followerId, followedId, time);
          if (created) {
            try {
              await emitViaSocketServer(followerId, "followRequest", { targetId: followedId, time });
            } catch (e) {
              console.error("[api/follow] socket follow request notify failed:", e);
            }
          }
          return res.status(200).json({ message: "Follow request sent", requested: true });
        }
      }

      // One atomic upsert decides whether this request created the follow, so two simultaneous
      // taps cannot both bump the counters.
      const result = await followers.updateOne(
        { followerId, followedId },
        { $setOnInsert: { followerId, followedId, time } },
        { upsert: true }
      );

      if (!result.upsertedCount) {
        target.isFollowing = true;
        return res.status(200).json({
          message: "User is already following the target user",
          alreadyFollowing: true,
          followedDetails: target,
        });
      }

      // Each counter update hands back the account as it now stands, so nothing is read again.
      const [followedDetails, followerDetails] = await Promise.all([
        users.findOneAndUpdate(
          { _id: new ObjectId(followedId) },
          { $inc: { followers: 1 } },
          { projection, returnDocument: "after" }
        ),
        users.findOneAndUpdate(
          { _id: new ObjectId(followerId) },
          { $inc: { following: 1 } },
          { projection, returnDocument: "after" }
        ),
      ]);
      if (followedDetails) followedDetails.isFollowing = true;
      try {
        await emitViaSocketServer(followerId, "follow", {
          followedDetails,
          followerDetails,
          time,
          /** Explicit flag so clients never rely on nested booleans that can drop across the wire */
          following: true,
        });
      } catch (e) {
        console.error("[api/follow] socket follow notify failed:", e);
      }

      return res.status(200).json({
        message: "User is now following the target user",
      });
    }

    // Taking back a request that is still waiting is not an unfollow.
    if (await deleteRequest(db, followerId, followedId)) {
      try {
        await emitViaSocketServer(followerId, "followRequestCancelled", { targetId: followedId });
      } catch (e) {
        console.error("[api/follow] socket follow request cancel notify failed:", e);
      }
      return res.status(200).json({ message: "Follow request cancelled", cancelled: true });
    }

    // Unfollowing is always allowed, even across a block or for an account that is gone.
    const removed = await removeFollow(db, followerId, followedId);

    if (!removed) {
      const followedDetails = await users.findOne({ _id: new ObjectId(followedId) }, { projection });
      if (followedDetails) followedDetails.isFollowing = false;
      return res.status(200).json({
        message: "User is not following the target user",
        notFollowing: true,
        followedDetails,
      });
    }

    // Only a real unfollow tells anyone, so only then are both accounts read (together).
    const [followedDetails, followerDetails] = await Promise.all([
      users.findOne({ _id: new ObjectId(followedId) }, { projection }),
      users.findOne({ _id: new ObjectId(followerId) }, { projection }),
    ]);
    if (followedDetails) followedDetails.isFollowing = false;

    try {
      await emitViaSocketServer(followerId, "unfollow", {
        followedDetails,
        followerDetails,
        time,
        following: false,
      });
    } catch (e) {
      console.error("[api/follow] socket unfollow notify failed:", e);
    }

    return res.status(200).json({
      message: "User has now unfollowed the target user",
    });
  } catch (error) {
    console.error("Error:", error);

    // MongoDB duplicate key (11000): a simultaneous request created the same follow first.
    if (error && typeof error === "object" && "code" in error && error.code === 11000) {
      return res.status(200).json({
        message: follow
          ? "User is already following the target user"
          : "User is not following the target user",
        alreadyProcessed: true,
      });
    }

    // Never echo the underlying error to the client.
    return res.status(500).json({ message: "Internal Server Error" });
  }
}
