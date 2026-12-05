import { addInteractionFlags } from "@/lib/apiUtils";
import { excludeAuthors, getHiddenAuthorIds } from "@/lib/hiddenAuthors";
import { loadPostForViewer } from "@/lib/postAudience";
import { withAuthors } from "@/lib/postAuthors";
import { pagingMeta, DEFAULT_COMMENT_LIMIT, MAX_API_LIMIT, parsePaging } from "@/lib/apiPagination";
import { verifyToken } from "@/lib/auth";
import { MongoDBClient } from "@/lib/mongodb";
import { Payload } from "@/lib/types/type";
import { ObjectId } from "mongodb";
import type { NextApiRequest, NextApiResponse } from "next";

export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") return res.status(405).json({ message: "Method Not Allowed" });

  try {
    const postId = req.query.postId as string | undefined;
    if (!postId) return res.status(400).json({ error: "postId required" });

    const { limit: pageLimit, skip } = parsePaging(req, {
      defaultLimit: DEFAULT_COMMENT_LIMIT,
      maxLimit: MAX_API_LIMIT,
    });

    const cookie = decodeURIComponent(req.cookies.velo_12 ? req.cookies.velo_12 : "").replace(
      /"/g,
      ""
    );
    let payload: Payload | null = null;
    try {
      if (cookie) payload = (await verifyToken(cookie as unknown as string)) as unknown as Payload;
    } catch {
      payload = null;
    }

    const db = await new MongoDBClient().init();
    const collection = db.users();
    const commentsCollection = db.postsComments();
    const fetchLimit = pageLimit + 1;

    // The replies of a post you can't read (or that was hidden) are not yours to read either. The
    // viewer's blocked and muted authors do not depend on the post, so both are read together.
    const [post, hiddenIds] = await Promise.all([
      loadPostForViewer(db, postId, payload?._id),
      // Replies an admin hid stay hidden, and so do replies by anyone this viewer blocked or muted.
      payload?._id ? getHiddenAuthorIds(db, payload._id) : Promise.resolve([] as string[]),
    ]);
    if (!post) {
      return res.status(404).json({ error: "Post not found" });
    }

    const docs = await commentsCollection
      .find({ ParentId: postId, hidden: { $ne: true }, ...excludeAuthors(hiddenIds) })
      // Newest first by default; `order=asc` reads a conversation from its start (replies).
      .sort({ TimeOfPost: req.query.order === "asc" ? 1 : -1 })
      .skip(skip)
      .limit(fetchLimit)
      .toArray();

    const hasMore = docs.length > pageLimit;
    const comments = await withAuthors(db, docs.slice(0, pageLimit));

    const user =
      payload?._id != null
        ? await collection.findOne({ _id: new ObjectId(payload._id) }, { projection: { _id: 1 } })
        : null;

    if (user) {
      await addInteractionFlags(db, comments, user._id.toString());
    }

    const body = user
      ? { comments, message: "Success" as const }
      : { comments, messge: "Sign in" as const };

    return res.status(200).json({
      data: body,
      pagination: pagingMeta(skip, pageLimit, hasMore),
    });
  } catch (err) {
    console.error("Error: ", err);
    res.status(500).json({ error: "Internal server error." });
  }
}
