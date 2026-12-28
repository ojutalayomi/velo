import { ObjectId, type Filter } from "mongodb";

import type { CallHistoryItem } from "@/lib/callHistoryView";
import { parseCallRecord, type CallOutcome } from "@/lib/callRecord";

/**
 * Call history rows (`Calls`). The socket server writes one when a call ends
 * (velo-socket/src/lib/callHistory.ts); calls from before that are copied from their chat cards by
 * `npm run backfill:calls`.
 */
export interface CallHistoryDoc {
  _id: ObjectId;
  /** For a call between hand-picked people: the DM it began in, or empty. */
  chatId: string;
  chatType: "DM" | "Group" | "People";
  callType: "audio" | "video";
  outcome: CallOutcome;
  callerId: string;
  /** Everyone who should see it: the caller, whoever was rung, whoever joined. */
  people: string[];
  /** Who was in the call at any point. Missing on copied group calls: old cards only kept a count. */
  joined?: string[];
  /** Who turned it down (calls between hand-picked people). */
  declined?: string[];
  participants: number;
  durationSec: number;
  startedAt?: Date;
  endedAt: Date;
}

export const CALLS_COLLECTION = "Calls";
export const CALL_PAGE_SIZE = 30;

/** Position in the list: the row's time, then its id for calls that ended in the same instant. */
export const callCursor = (doc: Pick<CallHistoryDoc, "_id" | "endedAt">) =>
  `${doc.endedAt.getTime()}_${doc._id.toHexString()}`;

export function parseCallCursor(value: string | null): { endedAt: Date; _id: ObjectId } | null {
  const match = /^(\d{1,15})_([a-f0-9]{24})$/.exec(value ?? "");
  return match ? { endedAt: new Date(Number(match[1])), _id: new ObjectId(match[2]) } : null;
}

/** Calls `userId` was part of. `missed`: only the ones they never picked up (declining is not missing). */
export function callHistoryFilter(
  userId: string,
  { missed = false, before = null }: { missed?: boolean; before?: ReturnType<typeof parseCallCursor> } = {}
): Filter<CallHistoryDoc> {
  const and: Filter<CallHistoryDoc>[] = [];
  if (missed) {
    and.push({
      callerId: { $ne: userId },
      declined: { $ne: userId },
      $or: [
        { outcome: "missed" },
        { outcome: "completed", $and: [{ joined: { $exists: true } }, { joined: { $ne: userId } }] },
      ],
    } as Filter<CallHistoryDoc>);
  }
  if (before) {
    and.push({
      $or: [{ endedAt: { $lt: before.endedAt } }, { endedAt: before.endedAt, _id: { $lt: before._id } }],
    });
  }
  return { people: userId, ...(and.length ? { $and: and } : {}) } as Filter<CallHistoryDoc>;
}

/** How the call went for the person looking at it. The rule behind `missed` above, row by row. */
export function callDirection(
  doc: Pick<CallHistoryDoc, "callerId" | "outcome" | "joined" | "declined">,
  viewerId: string
): CallHistoryItem["direction"] {
  if (doc.callerId === viewerId) return "outgoing";
  if (doc.outcome === "completed" && doc.joined?.includes(viewerId)) return "incoming";
  if (doc.outcome === "declined" || doc.declined?.includes(viewerId)) return "declined";
  if (doc.outcome === "missed") return "missed";
  return doc.joined ? "missed" : "incoming";
}

/** The other person of a DM call. */
export const otherPerson = (doc: Pick<CallHistoryDoc, "people">, viewerId: string) =>
  doc.people.find((id) => id !== viewerId) ?? "";

/** The history row for a call card already in a chat, or null when the card can't be read. */
export function historyFromMessage(
  message: { _id: ObjectId; chatId: string; chatType?: string; content?: string; timestamp?: string; receiverId?: string },
  members: string[]
): CallHistoryDoc | null {
  const record = parseCallRecord(message.content);
  const endedAt = new Date(message.timestamp ?? "");
  if (!record || Number.isNaN(endedAt.getTime())) return null;
  const isGroup = message.chatType === "Group";
  const callee = isGroup
    ? ""
    : message.receiverId && message.receiverId !== record.callerId
      ? message.receiverId
      : (members.find((id) => id !== record.callerId) ?? "");
  if (!isGroup && !callee) return null;
  const people = [...new Set([record.callerId, ...(isGroup ? members : [callee])])];
  return {
    _id: message._id, // running the copy again finds the same row
    chatId: String(message.chatId),
    chatType: isGroup ? "Group" : "DM",
    callType: record.callType,
    outcome: record.outcome,
    callerId: record.callerId,
    people,
    ...(isGroup ? {} : { joined: record.outcome === "completed" ? people : [record.callerId] }),
    participants: record.participants,
    durationSec: record.durationSec,
    endedAt,
  };
}
