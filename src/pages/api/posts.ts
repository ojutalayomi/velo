import { ObjectId } from "mongodb";
import type { NextApiRequest, NextApiResponse } from "next";

import { pagingMeta, parsePaging } from "@/lib/apiPagination";
import { verifyToken } from "@/lib/auth";
import { getFollowedIds } from "@/lib/followedIds";
import { HOME_RANKED_WINDOW, hydrateFeedItems, mongoOpenLoader, selectFollowingPage } from "@/lib/followingFeed";
import { excludeAuthors, getHiddenAuthorIds } from "@/lib/hiddenAuthors";
import { MongoDBClient } from "@/lib/mongodb";
import { readablePostsFilter } from "@/lib/postAudience";
import { withAuthors } from "@/lib/postAuthors";
import type { Payload, PostSchema } from "@/lib/types/type";

import { addInteractionFlags } from "../../lib/apiUtils";

export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    return res.status(405).json({ message: "Method Not Allowed" });
  }

  try {
    const rawCookie = req.cookies.velo_12;
    const cookie = rawCookie?.replace(/^"|"$/g, "");
    const payload = cookie ? ((await verifyToken(cookie)) as unknown as Payload) : null;

    const { limit: pageLimit, skip } = parsePaging(req);

    const db = await new MongoDBClient().init();
    const user = payload?._id ? await db.users().findOne({ _id: new ObjectId(payload._id) }, { projection: { _id: 1 } }) : null;

    // `?sort=latest` keeps the old newest-first order; default is the ranked "For you" feed.
    const latest = req.query.sort === "latest";
    const followedIds = !latest && user ? await getFollowedIds(db, user._id.toString()) : [];

    const hiddenIds = user ? await getHiddenAuthorIds(db, user._id.toString()) : [];

    const readable = await readablePostsFilter(db, user?._id.toString());

    const { posts: pagePosts, hasMore } = await fetchPostsPage(db, skip, pageLimit, {
      ranked: !latest,
      followedIds,
      hiddenIds,
      readable,
    });

    if (user) {
      await addInteractionFlags(db, pagePosts, user._id.toString());
    }

    return res.json({
      data: pagePosts,
      pagination: pagingMeta(skip, pageLimit, hasMore),
    });
  } catch (error) {
    console.error("Error fetching posts:", error);
    return res.status(500).json({ message: "Internal Server Error" });
  }
}

async function fetchPostsPage(
  db: MongoDBClient,
  skip: number,
  limit: number,
  opts: { ranked: boolean; followedIds: string[]; hiddenIds: string[]; readable: Record<string, unknown> }
) {
  // Not hidden by an admin, not blocked or muted, published, and visible to this viewer.
  const match = { hidden: { $ne: true }, ...excludeAuthors(opts.hiddenIds), ...opts.readable };
  const { items, hasMore } = await selectFollowingPage({
    load: mongoOpenLoader(db, match),
    skip,
    limit,
    ranked: opts.ranked,
    mode: "forYou",
    followedIds: new Set(opts.followedIds),
    window: HOME_RANKED_WINDOW,
  });
  const batch = await hydrateFeedItems<PostSchema>(db, items);
  const posts = await withAuthors(db, batch);

  return { posts, hasMore };
}
