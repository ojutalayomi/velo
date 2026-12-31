import type { NextApiRequest, NextApiResponse } from "next";

import { profileAffiliation } from "@/lib/affiliations";
import { verifyToken } from "@/lib/auth";
import { MongoDBClient } from "@/lib/mongodb";
import { hasRequest } from "@/lib/followRequests";
import { readablePostsFilter } from "@/lib/postAudience";
import { canStartDm, isHiddenByPrivacy, PRIVATE_HIDDEN_FIELDS } from "@/lib/privateAccounts";
import { PUBLIC_PROFILE_PROJECTION, toPublicProfile } from "@/lib/publicProfile";
import { Payload } from "@/lib/types/type";

export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  if (req.method === "GET") {
    const { username } = req.query;

    try {
      const cookie = decodeURIComponent(req.cookies.velo_12 ? req.cookies.velo_12 : "").replace(
        /"/g,
        ""
      );
      let payload: Payload | null = null;
      if (cookie !== "" && cookie !== undefined) {
        payload = (await verifyToken(cookie)) as unknown as Payload;
      }
      const db = await new MongoDBClient().init();
      const users = db.users();
      const followers = db.followers();

      // Anyone may call this, so only fields named in lib/publicProfile are read or returned.
      if (typeof username !== "string") {
        return res.status(400).json({ message: "Invalid username" });
      }
      const user = await users.findOne({ username, isEmailConfirmed: { $ne: false } }, { projection: PUBLIC_PROFILE_PROJECTION });
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      const profile = toPublicProfile(user, payload?._id);
      profile.isFollowing = false;
      if (payload) {
        if (user._id.toString() !== payload._id) {
          const isFollowing = await followers.findOne({
            followerId: (payload as unknown as Payload)._id,
            followedId: user._id.toString(),
          });
          if (isFollowing) {
            profile.isFollowing = true;
          }
        }
      }

      // A private account shows strangers only who it is: no bio, photos, links or birthday, and no
      // posts (the post lists apply the same rule). `isRequested` lets the button say "Requested".
      const viewerId = payload?._id;
      const hidden = isHiddenByPrivacy({
        isPrivate: !!user.isPrivate,
        authorId: user._id.toString(),
        viewerId,
        follows: profile.isFollowing === true,
      });
      profile.canViewContent = !hidden;
      // Whether this viewer may start a DM, by the same rule the server applies when one is made
      // (so the Message button never disagrees with it). An existing chat is checked by the page.
      if (viewerId && viewerId !== user._id.toString() && user.isPrivate) {
        profile.canMessage = await canStartDm(db, viewerId, user._id.toString());
      }
      if (hidden) {
        for (const field of PRIVATE_HIDDEN_FIELDS) delete profile[field];
        profile.isRequested = viewerId ? await hasRequest(db, viewerId, user._id.toString()) : false;
      }

      // The number of posts the user has made: their own posts and quote posts, but not
      // comments or plain reposts, and not ones an admin hid. Counted here so the profile
      // doesn't have to guess it from however many posts happen to be loaded.
      const authorId = user._id.toString();
      const readable = await readablePostsFilter(db, payload?._id);
      const [affiliation, ownPosts, quotePosts] = await Promise.all([
        profileAffiliation(user),
        db.posts().countDocuments({ UserId: authorId, Type: "post", hidden: { $ne: true }, ...readable }),
        db.postsShares().countDocuments({ UserId: authorId, Type: "quote", hidden: { $ne: true }, ...readable }),
      ]);
      const postCount = ownPosts + quotePosts;

      return res.status(200).json({ ...profile, ...affiliation, postCount });
    } catch (error) {
      console.error("Error:", error);
      return res.status(500).json({ message: "Internal Server Error" });
    }
    // Remove the client.close() from finally block
  } else {
    res.status(405).json({ message: "Method Not Allowed" });
  }
}
