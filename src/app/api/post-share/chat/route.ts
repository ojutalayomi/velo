import { ObjectId } from "mongodb";
import { NextResponse } from "next/server";

import { canSendMessage } from "@/lib/chatPermissions";
import { MongoDBClient } from "@/lib/mongodb";
import { loadPostForViewer } from "@/lib/postAudience";
import { MAX_REEL_CHATS, reelShareBlockReason, reelUrl } from "@/lib/reelShare";
import { emitSequenceViaSocketServer } from "@/lib/socket";
import { getAuthenticatedUserId } from "@/lib/statusServer";
import { logTeamAction } from "@/lib/team";
import { getTeamActorId } from "@/lib/teamSession";

type SharedPost = { Type?: string; Visibility?: string; Image?: string[] };

type Outcome = { chatId: string; ok: boolean; error?: string };

/** Where links point: the configured site, falling back to the request's own origin in development. */
function originOf(request: Request) {
  const configured = (process.env.NEXT_PUBLIC_BASE_URL || "").replace(/\/+$/, "");
  return configured || new URL(request.url).origin;
}

/**
 * Sends a reel to up to five chats as a link. The message is plain text, so chat shows a card for it
 * and tapping it opens the reel. It goes through the socket server like any message the person
 * types, which applies its own checks (blocks, who may post) on top of the ones made here.
 */
export async function POST(request: Request) {
  try {
    const userId = await getAuthenticatedUserId();
    if (!userId) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

    const body = (await request.json().catch(() => ({}))) as { postId?: unknown; chatIds?: unknown };
    const { postId } = body;
    if (typeof postId !== "string" || !ObjectId.isValid(postId)) {
      return NextResponse.json({ message: "Invalid post" }, { status: 400 });
    }
    const chatIds = Array.isArray(body.chatIds) ? Array.from(new Set(body.chatIds)) : null;
    if (!chatIds || !chatIds.every((id) => typeof id === "string" && ObjectId.isValid(id))) {
      return NextResponse.json({ message: "Invalid chats" }, { status: 400 });
    }
    if (chatIds.length === 0) return NextResponse.json({ message: "Choose at least one chat" }, { status: 400 });
    if (chatIds.length > MAX_REEL_CHATS) {
      return NextResponse.json({ message: `You can send to up to ${MAX_REEL_CHATS} chats at once` }, { status: 400 });
    }

    const db = await new MongoDBClient().init();
    const post = (await loadPostForViewer(db, postId, userId)) as SharedPost | null;
    if (!post) return NextResponse.json({ message: "Post not found" }, { status: 404 });
    const blocked = reelShareBlockReason(post);
    if (blocked) return NextResponse.json({ message: blocked }, { status: 422 });

    const me = await db
      .users()
      .findOne(
        { _id: new ObjectId(userId) },
        { projection: { name: 1, username: 1, displayPicture: 1, verified: 1 } }
      );
    const link = reelUrl(originOf(request), postId);

    const results: Outcome[] = [];
    const events: { event: "chatMessage"; payload: Record<string, unknown> }[] = [];
    for (const chatId of chatIds as string[]) {
      const [membership, chat] = await Promise.all([
        db.chatParticipants().findOne({ chatId, userId }, { projection: { _id: 1, deleted: 1 } }),
        db
          .chats()
          .findOne({ _id: new ObjectId(chatId) }, { projection: { chatType: 1, adminIds: 1, onlyAdminsCanSend: 1 } }),
      ]);
      if (!membership || membership.deleted || !chat) {
        results.push({ chatId, ok: false, error: "You are not a member of this chat" });
        continue;
      }
      if (!canSendMessage({ chatType: chat.chatType, onlyAdminsCanSend: chat.onlyAdminsCanSend, adminIds: chat.adminIds, userId })) {
        results.push({ chatId, ok: false, error: "Only admins can send messages in this chat" });
        continue;
      }

      // A group's messages are addressed to the group; anything else to the other person (or yourself).
      let receiverId = chatId;
      if (chat.chatType !== "Group") {
        const other = await db
          .chatParticipants()
          .findOne({ chatId, userId: { $ne: userId } }, { projection: { userId: 1 } });
        receiverId = other ? String(other.userId) : userId;
      }

      events.push({
        event: "chatMessage",
        payload: {
          _id: new ObjectId().toHexString(),
          chatId,
          receiverId,
          // The socket server replaces the sender with the connected account.
          sender: {
            id: userId,
            name: me?.name ?? "",
            username: me?.username ?? "",
            displayPicture: me?.displayPicture ?? "",
            verified: Boolean(me?.verified),
          },
          content: link,
          timestamp: new Date().toISOString(),
          chatType: chat.chatType,
          messageType: "Text",
          reactions: [],
          attachments: [],
          quotedMessageId: "",
          status: "sent",
          mentions: [],
        },
      });
      results.push({ chatId, ok: true });
    }

    if (events.length > 0) {
      try {
        await emitSequenceViaSocketServer(userId, events);
      } catch (error) {
        console.error("[api/post-share/chat] could not hand the messages to the socket server:", error);
        return NextResponse.json({ message: "Could not send. Try again." }, { status: 502 });
      }
    }

    const sent = results.filter((result) => result.ok).length;
    if (sent === 0) {
      return NextResponse.json({ message: results[0]?.error ?? "Could not send", data: { results } }, { status: 403 });
    }
    await logTeamAction(userId, await getTeamActorId(), "message");
    return NextResponse.json({ data: { results } });
  } catch (error) {
    console.error("[api/post-share/chat] POST failed:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}
