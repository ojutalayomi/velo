/** @jest-environment node */
import { ObjectId } from "mongodb";

import { deleteChatCompletely } from "@/lib/chatDeletion";

/** Collections that remember every call, in one shared order, and really remove what a filter matches. */
function world(rows: Record<string, Record<string, unknown>[]>) {
  const order: string[] = [];
  const same = (a: unknown, b: unknown) => String(a) === String(b);
  const matches = (row: Record<string, unknown>, filter: Record<string, unknown>) =>
    Object.entries(filter).every(([key, want]) => {
      if (want && typeof want === "object" && "$in" in (want as object)) {
        return (want as { $in: unknown[] }).$in.some((v) => same(v, row[key]));
      }
      return same(row[key], want);
    });
  const collection = (name: string) => ({
    find: (filter: Record<string, unknown>) => ({
      async *[Symbol.asyncIterator]() {
        for (const row of [...(rows[name] ?? [])]) if (matches(row, filter)) yield row;
      },
    }),
    deleteMany: jest.fn(async (filter: Record<string, unknown>) => {
      order.push(`${name}.deleteMany`);
      const before = rows[name]?.length ?? 0;
      rows[name] = (rows[name] ?? []).filter((r) => !matches(r, filter));
      return { deletedCount: before - rows[name].length };
    }),
    deleteOne: jest.fn(async (filter: Record<string, unknown>) => {
      order.push(`${name}.deleteOne`);
      const i = (rows[name] ?? []).findIndex((r) => matches(r, filter));
      if (i >= 0) rows[name].splice(i, 1);
      return { deletedCount: i >= 0 ? 1 : 0 };
    }),
  });
  const db = {
    chats: () => collection("chats"),
    chatMessages: () => collection("messages"),
    chatReactions: () => collection("reactions"),
    readReceipts: () => collection("receipts"),
    chatInvites: () => collection("invites"),
    chatSettings: () => collection("settings"),
    chatParticipants: () => collection("participants"),
    files: () => collection("files"),
  };
  return { db: db as never, rows, order };
}

const CHAT = new ObjectId().toString();
const OTHER = new ObjectId().toString();
const m = (id: string, chatId: string) => ({ _id: id, chatId });

function seed() {
  return world({
    chats: [{ _id: CHAT }, { _id: OTHER }],
    messages: [m("m1", CHAT), m("m2", CHAT), m("m3", OTHER)],
    reactions: [{ messageId: "m1" }, { messageId: "m2" }, { messageId: "m2" }, { messageId: "m3" }],
    receipts: [{ chatId: CHAT }, { chatId: CHAT }, { chatId: OTHER }],
    invites: [{ chatId: CHAT }, { chatId: OTHER }],
    settings: [{ chatId: CHAT, userId: "a" }, { chatId: CHAT, userId: "b" }, { chatId: OTHER, userId: "a" }],
    participants: [{ chatId: CHAT, userId: "a" }, { chatId: CHAT, userId: "b" }, { chatId: OTHER, userId: "a" }],
  });
}

it("removes the chat and everything that belongs to it", async () => {
  const { db, rows } = seed();
  const counts = await deleteChatCompletely(db, CHAT);
  expect(counts).toEqual({ messages: 2, reactions: 3, readReceipts: 2, invites: 1, settings: 2, participants: 2, files: 0, filesNotRemoved: 0 });
  expect(rows.chats.map((c) => String(c._id))).toEqual([OTHER]);
  expect(rows.messages).toEqual([m("m3", OTHER)]);
  expect(rows.participants).toHaveLength(1);
});

it("leaves every other chat exactly as it was", async () => {
  const { db, rows } = seed();
  await deleteChatCompletely(db, CHAT);
  expect(rows.reactions).toEqual([{ messageId: "m3" }]);
  expect(rows.receipts).toEqual([{ chatId: OTHER }]);
  expect(rows.invites).toEqual([{ chatId: OTHER }]);
  expect(rows.settings).toEqual([{ chatId: OTHER, userId: "a" }]);
  expect(rows.participants).toEqual([{ chatId: OTHER, userId: "a" }]);
});

it("deletes reactions before the messages they point at, and the chat before its member list", async () => {
  const { db, order } = seed();
  await deleteChatCompletely(db, CHAT);
  expect(order.indexOf("reactions.deleteMany")).toBeLessThan(order.indexOf("messages.deleteMany"));
  expect(order.indexOf("chats.deleteOne")).toBeLessThan(order.indexOf("participants.deleteMany"));
  expect(order.at(-1)).toBe("participants.deleteMany");
});

it("keeps the member list when an earlier step fails, so a member can try again", async () => {
  const { db, rows } = seed();
  (db as { chatInvites: () => { deleteMany: jest.Mock } }).chatInvites = () => ({
    deleteMany: jest.fn().mockRejectedValue(new Error("db down")),
  });
  await expect(deleteChatCompletely(db, CHAT)).rejects.toThrow("db down");
  expect(rows.chats).toHaveLength(2);
  expect(rows.participants.filter((p) => p.chatId === CHAT)).toHaveLength(2);
});

it("can be run again on a half-deleted chat", async () => {
  const { db, rows } = seed();
  rows.messages = [];
  const counts = await deleteChatCompletely(db, CHAT);
  expect(counts.messages).toBe(0);
  expect(rows.chats.map((c) => String(c._id))).toEqual([OTHER]);
});

it("handles a chat with more messages than one batch of reactions", async () => {
  const many = Array.from({ length: 2500 }, (_, i) => m(`x${i}`, CHAT));
  const { db, rows } = world({
    chats: [{ _id: CHAT }],
    messages: many,
    reactions: many.map((x) => ({ messageId: x._id })).concat([{ messageId: "keep" }]),
    receipts: [],
    invites: [],
    settings: [],
    participants: [],
  });
  const counts = await deleteChatCompletely(db, CHAT);
  expect(counts.messages).toBe(2500);
  expect(counts.reactions).toBe(2500);
  expect(rows.reactions).toEqual([{ messageId: "keep" }]);
});

describe("the files a chat's messages attached", () => {
  const withFiles = () =>
    world({
      chats: [{ _id: CHAT }],
      messages: [
        { _id: "m1", chatId: CHAT, attachments: ["2026/a.png", { key: "2026/b.mp4", name: "b" }] },
        { _id: "m2", chatId: CHAT, attachments: ["2026/a.png", "", 7] },
        { _id: "m3", chatId: OTHER, attachments: ["2026/keep.png"] },
      ],
      files: [{ key: "2026/a.png" }, { key: "2026/b.mp4" }, { key: "2026/keep.png" }],
      participants: [{ chatId: CHAT, userId: "a" }],
    });

  it("removes their records and asks for their objects to be deleted, once each, never another chat's", async () => {
    const w = withFiles();
    const deleteObjects = jest.fn(async (_keys: string[]) => {});
    const counts = await deleteChatCompletely(w.db, CHAT, { deleteObjects });
    expect(counts).toMatchObject({ files: 2, filesNotRemoved: 0 });
    expect(w.rows.files).toEqual([{ key: "2026/keep.png" }]);
    expect(deleteObjects).toHaveBeenCalledTimes(1);
    expect([...deleteObjects.mock.calls[0][0]].sort()).toEqual(["2026/a.png", "2026/b.mp4"]);
  });

  it("removes the objects only after the chat and its messages are gone", async () => {
    const w = withFiles();
    let orderWhenCalled: string[] = [];
    await deleteChatCompletely(w.db, CHAT, { deleteObjects: async () => void (orderWhenCalled = [...w.order]) });
    expect(orderWhenCalled).toEqual(expect.arrayContaining(["messages.deleteMany", "chats.deleteOne", "participants.deleteMany"]));
  });

  it("counts a storage failure instead of failing the deletion", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    const w = withFiles();
    const counts = await deleteChatCompletely(w.db, CHAT, { deleteObjects: async () => { throw new Error("s3 down"); } });
    expect(counts).toMatchObject({ files: 2, filesNotRemoved: 2 });
    expect(w.rows.chats).toEqual([]);
  });

  it("only removes records when no storage deleter is given", async () => {
    const w = withFiles();
    expect((await deleteChatCompletely(w.db, CHAT)).files).toBe(2);
  });
});
