/** @jest-environment node */
import { ObjectId } from "mongodb";

import { verifyToken } from "@/lib/auth";
import handler from "@/pages/api/chats";

type Row = Record<string, unknown>;
const same = (a: unknown, b: unknown) => String(a) === String(b);
const matches = (row: Row, filter: Row): boolean =>
  Object.entries(filter).every(([key, want]) => {
    if (key === "$or") return (want as Row[]).some((f) => matches(row, f));
    if (want && typeof want === "object" && "$in" in (want as Row)) {
      const list = (want as { $in: unknown[] }).$in;
      const value = row[key];
      return Array.isArray(value) ? value.some((v) => list.some((w) => same(v, w))) : list.some((w) => same(value, w));
    }
    return same(row[key], want);
  });

const queries: Record<string, number> = {};
const collection = (name: string, rows: () => Row[]) => ({
  find: (filter: Row = {}) => {
    queries[name] = (queries[name] ?? 0) + 1;
    const out = rows().filter((r) => matches(r, filter));
    const cursor = { sort: () => cursor, skip: () => cursor, limit: () => cursor, toArray: async () => out };
    return cursor;
  },
  findOne: async (filter: Row = {}) => {
    queries[name] = (queries[name] ?? 0) + 1;
    return rows().find((r) => matches(r, filter)) ?? null;
  },
});

const me = new ObjectId();
const friends = Array.from({ length: 4 }, () => new ObjectId());
const members = Array.from({ length: 6 }, () => new ObjectId());
const groupId = new ObjectId();
const dmIds = friends.map(() => new ObjectId());

const users: Row[] = [
  { _id: me, name: "Me", username: "me", password: "hash" },
  ...friends.map((id, i) => ({ _id: id, name: `Friend ${i}`, username: `f${i}`, lastSeen: "2026-01-01T00:00:00.000Z", displayPicture: `p${i}` })),
  ...members.map((id, i) => ({ _id: id, name: `Member ${i}`, username: `m${i}`, verified: i === 0 })),
];
const chats: Row[] = [
  ...dmIds.map((id) => ({ _id: id, chatType: "DM", name: {} })),
  { _id: groupId, chatType: "Group", name: "Group" },
];
const participants: Row[] = [
  ...dmIds.flatMap((id, i) => [
    { _id: new ObjectId(), chatId: String(id), userId: String(me), chatType: "DM", unreadCount: i, chatSettings: { isMuted: false } },
    { _id: new ObjectId(), chatId: String(id), userId: String(friends[i]), chatType: "DM", unreadCount: 9, chatSettings: { isMuted: true } },
  ]),
  ...[me, ...members].map((id) => ({ _id: new ObjectId(), chatId: String(groupId), userId: String(id), chatType: "Group", unreadCount: 0, chatSettings: {} })),
];
// Friend 1 hides last seen.
const settings: Row[] = [{ userId: String(friends[1]), showLastSeen: false }];
const messageId = new ObjectId();
const messages: Row[] = [
  { _id: messageId, chatId: String(groupId), timestamp: "2026-01-02T00:00:00.000Z", attachments: [], sender: { id: String(members[0]) } },
];
const receipts: Row[] = [{ messageId: String(messageId), userId: String(members[1]), chatId: String(groupId), readAt: "2026-01-02T00:01:00.000Z" }];
const reactions: Row[] = [{ messageId: String(messageId), userId: String(members[2]), emoji: "x" }];

const mockDb = {
  users: () => collection("users", () => users),
  userSettings: () => collection("userSettings", () => settings),
  chats: () => collection("chats", () => chats),
  chatParticipants: () => collection("chatParticipants", () => participants),
  chatMessages: () => collection("chatMessages", () => messages),
  readReceipts: () => collection("readReceipts", () => receipts),
  chatReactions: () => collection("chatReactions", () => reactions),
  files: () => collection("files", () => []),
};

jest.mock("@/lib/mongodb", () => ({ MongoDBClient: jest.fn().mockImplementation(() => ({ init: async () => mockDb })) }));
jest.mock("@/lib/auth", () => ({ verifyToken: jest.fn() }));
jest.mock("@/lib/socket", () => ({ emitViaSocketServer: jest.fn(), emitSequenceViaSocketServer: jest.fn() }));

const load = async () => {
  for (const key of Object.keys(queries)) delete queries[key];
  (verifyToken as jest.Mock).mockResolvedValue({ _id: String(me), exp: 9999999999 });
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() };
  await handler({ method: "GET", query: {}, cookies: { velo_12: "t" } } as never, res as never);
  expect(res.status).toHaveBeenCalledWith(200);
  return res.json.mock.calls[0][0] as { chats: Row[]; messages: Row[] };
};

it("loads every person on the chat list with one query (plus one for message senders) and one privacy query", async () => {
  await load();
  expect(queries.users).toBe(2); // participants, message senders: not one per person
  expect(queries.userSettings).toBe(1);
  expect(queries.readReceipts).toBe(1);
  expect(queries.chatReactions).toBe(1);
});

it("still shows names, last seen and hidden last seen the way it did", async () => {
  const { chats: out } = await load();
  const dm0 = out.find((c) => String(c._id) === String(dmIds[0]))! as Row & { name: Row; participants: Row[] };
  expect(dm0.name[String(friends[0])]).toBe("Friend 0");
  expect(dm0.timestamp).toBe("2026-01-01T00:00:00.000Z");
  const theirs = dm0.participants.find((p) => p.userId === String(friends[0]))!;
  expect(theirs).toMatchObject({ name: "Friend 0", username: "f0", displayPicture: "p0", isBot: false });
  expect(theirs).not.toHaveProperty("chatSettings");

  const dm1 = out.find((c) => String(c._id) === String(dmIds[1]))!;
  expect(dm1.lastSeenHidden).toBe(true);
  expect(dm1.timestamp).toBeUndefined();

  const group = out.find((c) => String(c._id) === String(groupId))! as Row & { participants: Row[] };
  expect(group.participants).toHaveLength(7);
  expect(group.participants.find((p) => p.userId === String(members[0]))).toMatchObject({ name: "Member 0", verified: true });
});

it("never reads password hashes while building the list", async () => {
  const { chats: out } = await load();
  expect(JSON.stringify(out)).not.toContain("hash");
});

it("attaches read receipts and reactions to their messages", async () => {
  const { messages: out } = await load();
  const message = out[0] as Row & { isRead: Row; reactions: Row[] };
  expect(message.isRead[String(members[1])]).toBe(true);
  expect(message.reactions).toHaveLength(1);
});
