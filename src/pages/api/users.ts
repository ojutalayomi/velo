import { ObjectId } from "mongodb";
import type { NextApiRequest, NextApiResponse } from "next";

import { pagingMeta, parsePaging } from "@/lib/apiPagination";
import { verifyToken } from "@/lib/auth";
import { SocialMediaUser, UserSchema } from "@/lib/class/User";
import { blockedEitherWay, DISCOVERABLE_USERS, excludeUserIds } from "@/lib/discoverableUsers";
import { hasRequest } from "@/lib/followRequests";
import { MongoDBClient } from "@/lib/mongodb";
import { redactPrivateRow } from "@/lib/privateAccounts";
import { Payload } from "@/lib/types/type";

export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    return res.status(405).json({ message: "Method Not Allowed" });
  }
  const { query, search } = req.query;

  if (!query) {
    return res.status(400).json({ error: "Query parameter is required" });
  }

  const cookie = decodeURIComponent(req.cookies.velo_12 ? req.cookies.velo_12 : "").replace(
    /"/g,
    ""
  );

  try {
    let payload: Payload | null = null;
    if (cookie) {
      try {
        payload = (await verifyToken(cookie as unknown as string)) as unknown as Payload;
      } catch {
        payload = null;
      }
    }

    const db = await new MongoDBClient().init();

    if (search) {
      const qSearch = Array.isArray(query) ? query[0] : query;
      if (!ObjectId.isValid(qSearch as string)) {
        res.status(400).json({ error: "Invalid ObjectId format" });
        return;
      }
      // A sign-up that was never confirmed is not a person yet. (Suspended accounts stay findable
      // here: an existing chat with one still has to show who it was with.)
      const foundUser = await db.users().findOne({
        $or: [{ _id: new ObjectId(qSearch as string) }, { username: qSearch as string }],
        isEmailConfirmed: { $ne: false },
      });

      if (!foundUser) {
        return res.status(400).json({ error: "User not found" });
      }

      const [person] = await addIsFollowing(db, [foundUser as UserSchema], payload);
      // Lets a follow button say "Requested" while a private account has yet to answer.
      const isRequested =
        !!payload?._id && !!person.isPrivate && !person.isFollowing
          ? await hasRequest(db, String(payload._id), String(person._id))
          : false;
      return res.status(200).json({
        data: [{ ...person, isRequested }],
        pagination: pagingMeta(0, 1, false),
      });
    }

    const autocompleteQuery = String(Array.isArray(query) ? query[0] : query);
    const { limit: pageLimit, skip } = parsePaging(req, {
      defaultLimit: 15,
      maxLimit: 30,
    });
    const fetchLimit = pageLimit + 1;
    const hidden = payload?._id ? await blockedEitherWay(db, String(payload._id)) : [];

    const agg: Record<string, unknown>[] = [
      {
        $search: {
          index: "Users",
          compound: {
            should: [
              {
                autocomplete: {
                  query: autocompleteQuery,
                  path: "name",
                  fuzzy: {
                    maxEdits: 1,
                  },
                  tokenOrder: "any",
                },
              },
              {
                autocomplete: {
                  query: autocompleteQuery,
                  path: "username",
                  fuzzy: {
                    maxEdits: 1,
                  },
                  tokenOrder: "any",
                },
              },
            ],
          },
        },
      },
      // Anyone can search, so only people who may be found, and nobody this viewer has blocked or been blocked by.
      { $match: { ...DISCOVERABLE_USERS, ...excludeUserIds(hidden) } },
      { $skip: skip },
      { $limit: fetchLimit },
      {
        $project: {
          password: 0,
          confirmationToken: 0,
          signUpCount: 0,
          lastLogin: 0,
          loginToken: 0,
          theme: 0,
          lastUpdate: 0,
          password_reset_time: 0,
          lastResetAttempt: 0,
          resetAttempts: 0,
          resetToken: 0,
          resetTokenExpiry: 0,
        },
      },
    ];

    const rawAgg = await db.users().aggregate(agg).toArray();
    const hasMore = rawAgg.length > pageLimit;
    const pageUsers = rawAgg.slice(0, pageLimit);
    const users = await addIsFollowing(db, pageUsers as UserSchema[], payload);

    return res.status(200).json({
      data: users,
      pagination: pagingMeta(skip, pageLimit, hasMore),
    });
  } catch (error) {
    console.error("An error occurred:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
}

async function addIsFollowing(db: MongoDBClient, users: UserSchema[], payload: Payload | null) {
  const userData = users.map((user) => new SocialMediaUser(user as UserSchema).getClientSafeData());

  return Promise.all(
    userData.map(async (obj) => {
      const isFollowing =
        payload?._id != null
          ? await db.followers().findOne({
              followerId: payload._id,
              followedId: obj._id.toString(),
            })
          : false;
      obj.isFollowing = !!isFollowing;
      // A private account the viewer doesn't follow shows only who it is.
      return redactPrivateRow(obj, payload?._id ?? undefined, !!isFollowing);
    })
  );
}
