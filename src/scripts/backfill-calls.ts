/**
 * Copies calls made before the `Calls` collection existed into it, from their chat cards, so they
 * show on the call history page. Safe to re-run: a call that already has a row is left alone.
 * Old group cards don't say who joined, so those calls are never listed as "missed" for someone who
 * was not there unless nobody answered; they go to the people who are in the group now.
 *
 * Deploy the socket server first (it records new calls), then run this.
 *
 *   npm run backfill:calls                    # dry run, changes nothing
 *   npm run backfill:calls -- --apply=<db>    # writes; <db> must be the database it is pointed at
 */
import type { ObjectId } from "mongodb";

import { CALLS_COLLECTION, historyFromMessage, type CallHistoryDoc } from "../lib/callHistory";
import { MongoDBClient } from "../lib/mongodb";

const BATCH = 500;

async function main() {
  const wrapper = await new MongoDBClient().init();
  const db = await wrapper.getDb();
  const target = process.argv.find((arg) => arg.startsWith("--apply="))?.slice("--apply=".length);
  if (target !== undefined && target !== db.databaseName) {
    throw new Error(`--apply=${target} does not match the database in use (${db.databaseName}). Nothing was changed.`);
  }
  const calls = db.collection<CallHistoryDoc>(CALLS_COLLECTION);
  let seen = 0;
  let known = 0;
  let unreadable = 0;
  let copied = 0;
  let after: ObjectId | null = null;
  for (;;) {
    const messages: Parameters<typeof historyFromMessage>[0][] = (await wrapper
      .chatMessages()
      .find(
        { messageType: "Call", ...(after ? { _id: { $gt: after } } : {}) } as never,
        { projection: { chatId: 1, chatType: 1, content: 1, timestamp: 1, receiverId: 1 } }
      )
      .sort({ _id: 1 })
      .limit(BATCH)
      .toArray()) as never;
    if (messages.length === 0) break;
    after = messages[messages.length - 1]._id;
    seen += messages.length;

    const chatIds = [...new Set(messages.map((m) => String(m.chatId)))];
    const members = new Map<string, string[]>();
    for (const row of await wrapper
      .chatParticipants()
      .find({ chatId: { $in: chatIds } }, { projection: { chatId: 1, userId: 1 } })
      .toArray()) {
      members.set(String(row.chatId), [...(members.get(String(row.chatId)) ?? []), row.userId]);
    }
    const key = (doc: Pick<CallHistoryDoc, "chatId" | "endedAt">) => `${doc.chatId}:${doc.endedAt.getTime()}`;
    const existing = new Set(
      (await calls.find({ chatId: { $in: chatIds } }, { projection: { chatId: 1, endedAt: 1 } }).toArray()).map(key)
    );
    const rows: CallHistoryDoc[] = [];
    for (const message of messages) {
      const row = historyFromMessage(message, members.get(String(message.chatId)) ?? []);
      if (!row) unreadable += 1;
      else if (existing.has(key(row))) known += 1;
      else rows.push(row);
    }
    if (target !== undefined && rows.length > 0) await calls.insertMany(rows, { ordered: false });
    copied += rows.length;
  }
  console.log(
    `${db.databaseName}: ${seen} call cards, ${known} already in the history, ${unreadable} unreadable, ${copied} ${target !== undefined ? "copied" : "to copy"}`
  );
  if (target === undefined) console.log(`\nDry run. Re-run with --apply=${db.databaseName} to copy them.`);
}

main()
  .catch((error) => {
    console.error("Backfill failed:", error);
    process.exitCode = 1;
  })
  .finally(() => process.exit());
