/** @jest-environment node */
import { ObjectId } from "mongodb";

import { verifyToken } from "@/lib/auth";
import handler from "@/pages/api/chats";

const me = new ObjectId().toString();
const them = new ObjectId().toString();
const chatId = new ObjectId().toString();
const settings = { isMuted: true, wallpaper: "preset:x", theme: "dark" };

const mockDb = {
  chats: () => ({ findOne: async () => ({ _id: new ObjectId(chatId), chatType: "Group", name: "g", adminIds: [me] }) }),
  chatParticipants: () => ({
    findOne: async () => ({ _id: 1 }),
    find: () => ({
      toArray: async () => [me, them].map((userId) => ({ userId, chatId, unreadCount: 4, pinned: true, chatSettings: settings })),
    }),
  }),
};

jest.mock("@/lib/mongodb", () => ({ MongoDBClient: jest.fn().mockImplementation(() => ({ init: async () => mockDb })) }));
jest.mock("@/lib/auth", () => ({ verifyToken: jest.fn() }));
jest.mock("@/lib/socket", () => ({ emitViaSocketServer: jest.fn(), emitSequenceViaSocketServer: jest.fn() }));

it("GET /api/chats?id= shows other members without their private chat settings", async () => {
  (verifyToken as jest.Mock).mockResolvedValue({ _id: me, exp: 9999999999 });
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() };
  await handler({ method: "GET", query: { id: chatId }, cookies: { velo_12: "t" } } as never, res as never);
  expect(res.status).toHaveBeenCalledWith(200);
  const body = res.json.mock.calls[0][0] as { participants: Record<string, unknown>[] };
  const mine = body.participants.find((p) => p.userId === me)!;
  const theirs = body.participants.find((p) => p.userId === them)!;
  expect(mine.chatSettings).toEqual(settings);
  expect(theirs).not.toHaveProperty("chatSettings");
  expect(theirs).not.toHaveProperty("unreadCount");
  expect(theirs).not.toHaveProperty("pinned");
});
