import type { NextApiRequest, NextApiResponse } from "next";

import { addInteractionFlags } from "@/lib/apiUtils";
import { withAuthors } from "@/lib/postAuthors";
import { pagingMeta, parsePaging } from "@/lib/apiPagination";
import { verifyToken } from "@/lib/auth";
import { getRankedList, pickRankedPage } from "@/lib/exploreFeed";
import { type FeedCandidate, hydrateFeedItems, mongoOpenLoader, selectFollowingPage } from "@/lib/followingFeed";
import { IMAGE_URL_PATTERN } from "@/lib/mediaType";
import { excludeAuthors, getHiddenAuthorIds } from "@/lib/hiddenAuthors";
import { MongoDBClient } from "@/lib/mongodb";
import { readablePostsFilter } from "@/lib/postAudience";
import type { Payload, PostSchema } from "@/lib/types/type";

export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    return res.status(405).json({ message: "Method Not Allowed" });
  }

  try {
    const rawCookie = req.cookies.velo_12;
    const cookie = rawCookie?.replace(/^"|"$/g, "");
    const payload = cookie
      ? ((await verifyToken(cookie).catch(() => null)) as unknown as Payload | null)
      : null;

    const { limit: pageLimit, skip } = parsePaging(req);
    const db = await new MongoDBClient().init();

    const filter = parseFilter(req.query.filter);
    if (filter === null) {
      return res.status(400).json({ message: "filter must be one of all, photos, videos, popular, hot" });
    }

    const hiddenIds = payload?._id ? await getHiddenAuthorIds(db, payload._id) : [];
    const { posts, hasMore } = await fetchExplorePosts(
      db,
      skip,
      pageLimit,
      filter,
      hiddenIds,
      await readablePostsFilter(db, payload?._id)
    );

    if (payload?._id) {
      await addInteractionFlags(db, posts as any, payload._id);
    }

    return res.json({
      data: posts,
      pagination: pagingMeta(skip, pageLimit, hasMore),
    });
  } catch (error) {
    console.error("Error fetching explore posts:", error);
    return res.status(500).json({ message: "Internal Server Error" });
  }
}

type ExploreFilter = "all" | "photos" | "videos" | "popular" | "hot";
const FILTERS = new Set<ExploreFilter>(["all", "photos", "videos", "popular", "hot"]);

function parseFilter(value: string | string[] | undefined): ExploreFilter | null {
  if (value === undefined || value === "") return "all";
  if (typeof value !== "string" || !FILTERS.has(value as ExploreFilter)) return null;
  return value as ExploreFilter;
}

async function fetchExplorePosts(
  db: MongoDBClient,
  skip: number,
  limit: number,
  filter: ExploreFilter,
  hiddenIds: string[],
  readable: Record<string, unknown>
) {
  let page: { items: FeedCandidate[]; hasMore: boolean };

  if (filter === "popular" || filter === "hot") {
    // A shared, briefly cached ranking; each page is re-read below with this viewer's filter.
    page = pickRankedPage(await getRankedList(db, filter), hiddenIds, skip, limit);
  } else {
    // Only posts that have at least one media item
    const match: Record<string, unknown> = {
      "Image.0": { $exists: true },
      hidden: { $ne: true },
      ...excludeAuthors(hiddenIds),
      ...readable,
    };
    if (filter === "photos") {
      match["Image.0"] = { $exists: true, $regex: IMAGE_URL_PATTERN, $options: "i" };
    } else if (filter === "videos") {
      match["Image.0"] = { $exists: true, $not: new RegExp(IMAGE_URL_PATTERN, "i") };
    }
    page = await selectFollowingPage({ load: mongoOpenLoader(db, match), skip, limit, ranked: false });
  }

  const batch = await hydrateFeedItems<PostSchema>(
    db,
    page.items,
    filter === "popular" || filter === "hot" ? { hidden: { $ne: true }, ...readable } : {}
  );
  const posts = await withAuthors(db, batch);

  return { posts, hasMore: page.hasMore };
}
