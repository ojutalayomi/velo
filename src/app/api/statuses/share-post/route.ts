import { ObjectId } from "mongodb";
import { NextResponse } from "next/server";

import { MongoDBClient } from "@/lib/mongodb";
import { loadPostForViewer } from "@/lib/postAudience";
import {
  bucketOf,
  reelMediaFor,
  reelShareBlockReason,
  reelStatusCaption,
  storageKeyOf,
} from "@/lib/reelShare";
import { createStatusForUser } from "@/lib/statusCreate";
import { copyIntoStatusBucket, discardStatusCopies } from "@/lib/statusCopy";
import { getAuthenticatedUserId, isStatusFileUrl } from "@/lib/statusServer";
import { allowsStatusSharing } from "@/lib/userPrivacy";

type SharedPost = { PostID?: string; UserId?: string; Type?: string; Visibility?: string; Image?: string[] };

/**
 * Adds a reel (a post with photos or videos) to the user's own status, credited to its author and
 * marked "Forwarded". It has to be a public post the user can read, and its author must not have
 * turned off "Share to status" (they can always share their own). The status gets its own copy of
 * each file, so the reel and the status can be deleted independently.
 */
export async function POST(request: Request) {
  try {
    const userId = await getAuthenticatedUserId();
    if (!userId) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

    const { postId } = (await request.json().catch(() => ({}))) as { postId?: unknown };
    if (typeof postId !== "string" || !ObjectId.isValid(postId)) {
      return NextResponse.json({ message: "Invalid post" }, { status: 400 });
    }

    const db = await new MongoDBClient().init();
    // The same answer for a post that doesn't exist and one this person may not read.
    const post = (await loadPostForViewer(db, postId, userId)) as SharedPost | null;
    if (!post?.UserId) return NextResponse.json({ message: "Post not found" }, { status: 404 });

    const blocked = reelShareBlockReason(post);
    if (blocked) return NextResponse.json({ message: blocked }, { status: 422 });

    if (post.UserId !== userId && !(await allowsStatusSharing(post.UserId, db))) {
      return NextResponse.json({ message: "The author has turned off sharing to status" }, { status: 403 });
    }

    const media = reelMediaFor(post.Image).filter((item) => isStatusFileUrl(item.url));
    if (media.length === 0) return NextResponse.json({ message: "There's nothing to share" }, { status: 422 });

    const author = await db
      .users()
      .findOne({ _id: new ObjectId(post.UserId) }, { projection: { username: 1 } });

    const copied: { mediaKey: string; mediaUrl: string }[] = [];
    try {
      for (const item of media) {
        const bucket = bucketOf(item.url);
        const key = storageKeyOf(item.url);
        if (!bucket || !key) throw new Error("unreadable media link");
        copied.push(await copyIntoStatusBucket({ bucket, key }, key.split("/").pop() || "reel"));
      }
    } catch (error) {
      console.error("[api/statuses/share-post] could not copy the media:", error);
      await discardStatusCopies(copied.map((copy) => copy.mediaKey));
      return NextResponse.json({ message: "Couldn't copy the reel. Try again." }, { status: 502 });
    }

    const items = media.map((item, index) => ({ mediaType: item.mediaType, ...copied[index] }));
    const created = await createStatusForUser(
      userId,
      { items, caption: reelStatusCaption(String(author?.username ?? "")) },
      db,
      { forwarded: true }
    );
    if (!created) {
      await discardStatusCopies(copied.map((copy) => copy.mediaKey));
      return NextResponse.json({ message: "Couldn't create the status" }, { status: 422 });
    }
    return NextResponse.json({ data: created.group ? [created.group] : [] }, { status: 201 });
  } catch (error) {
    console.error("[api/statuses/share-post] POST failed:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}
