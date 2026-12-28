import { ObjectId } from "mongodb";
import { NextResponse } from "next/server";

import { getSessionUserId } from "@/lib/auth";
import {
  CALL_PAGE_SIZE,
  callCursor,
  callDirection,
  callHistoryFilter,
  CALLS_COLLECTION,
  otherPerson,
  parseCallCursor,
  type CallHistoryDoc,
} from "@/lib/callHistory";
import { peopleTitle } from "@/lib/call/callState";
import type { CallHistoryItem } from "@/lib/callHistoryView";
import { MongoDBClient } from "@/lib/mongodb";
import { relatedUsers } from "@/lib/relatedUsers";

/** GET /api/calls?filter=missed&before=<cursor>: the caller's own call history, newest first. */
export async function GET(request: Request) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

  const params = new URL(request.url).searchParams;
  const rawCursor = params.get("before");
  const before = parseCallCursor(rawCursor);
  if (rawCursor && !before) return NextResponse.json({ message: "Invalid cursor" }, { status: 400 });

  try {
    const db = await new MongoDBClient().init();
    const docs = await (await db.getDb())
      .collection<CallHistoryDoc>(CALLS_COLLECTION)
      .find(callHistoryFilter(userId, { missed: params.get("filter") === "missed", before }))
      .sort({ endedAt: -1, _id: -1 })
      .limit(CALL_PAGE_SIZE + 1)
      .toArray();
    const page = docs.slice(0, CALL_PAGE_SIZE);

    const chatIds = [...new Set(page.map((doc) => doc.chatId).filter(Boolean))];
    const groupIds = [...new Set(page.filter((doc) => doc.chatType === "Group").map((doc) => doc.chatId))];
    const personIds = [...new Set(page.filter((doc) => doc.chatType !== "Group").flatMap((doc) => doc.people))].filter((id) => id !== userId);
    const [users, groups, memberships] = await Promise.all([
      relatedUsers(db, personIds.map((id) => ({ id, createdAt: "" }))),
      db
        .chats()
        .find(
          { _id: { $in: groupIds.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id)) } },
          { projection: { name: 1, groupDisplayPicture: 1 } }
        )
        .toArray(),
      db
        .chatParticipants()
        .find({ userId, chatId: { $in: chatIds } }, { projection: { chatId: 1 } })
        .toArray(),
    ]);
    const userById = new Map(users.map((user) => [user._id, user]));
    const groupById = new Map(groups.map((group) => [String(group._id), group]));
    const mine = new Set(memberships.map((row) => String(row.chatId)));

    const calls: CallHistoryItem[] = page.map((doc) => {
      const isGroup = doc.chatType === "Group";
      const people =
        doc.chatType === "People"
          ? doc.people.flatMap((id) => {
              const person = userById.get(id);
              return person ? [{ id, name: person.name, avatar: person.displayPicture }] : [];
            })
          : undefined;
      const personId = isGroup ? undefined : otherPerson(doc, userId);
      const user = personId ? userById.get(personId) : undefined;
      const group = isGroup ? groupById.get(doc.chatId) : undefined;
      const peer = people
        ? { name: peopleTitle(people.map((person) => person.name)) || "Deleted account", avatar: people[0]?.avatar ?? "" }
        : {
            id: personId,
            name: isGroup ? group?.name?.group || "Group" : user?.name || "Deleted account",
            avatar: (isGroup ? group?.groupDisplayPicture : user?.displayPicture) ?? "",
          };
      return {
        id: String(doc._id),
        chatId: people ? "" : doc.chatId, // such a call opens no chat, even when it began in a DM
        chatType: doc.chatType,
        callType: doc.callType,
        direction: callDirection(doc, userId),
        outcome: doc.outcome,
        durationSec: doc.durationSec,
        participants: doc.participants,
        endedAt: doc.endedAt.toISOString(),
        peer,
        ...(people ? { people } : {}),
        available: people ? people.length > 0 : mine.has(doc.chatId) && Boolean(isGroup ? group : user),
      };
    });
    return NextResponse.json(
      { calls, nextCursor: docs.length > CALL_PAGE_SIZE ? callCursor(page[page.length - 1]) : null },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("Call history failed:", error);
    return NextResponse.json({ message: "Could not load your calls" }, { status: 500 });
  }
}
