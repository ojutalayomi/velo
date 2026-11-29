/** @jest-environment node */
import { ObjectId } from "mongodb";

import { verifyToken } from "@/lib/auth";
import { deleteChatCompletely } from "@/lib/chatDeletion";
import { deleteChatObjects } from "@/lib/chatFiles";
import handler from "@/pages/api/chats";

const mockDb = { chats: jest.fn(), chatParticipants: jest.fn() };
const mockInit = jest.fn();

jest.mock("@/lib/mongodb", () => ({ MongoDBClient: jest.fn().mockImplementation(() => ({ init: mockInit })) }));
jest.mock("@/lib/auth", () => ({ verifyToken: jest.fn() }));
jest.mock("@/lib/socket", () => ({ emitViaSocketServer: jest.fn(), emitSequenceViaSocketServer: jest.fn() }));
jest.mock("@/lib/chatDeletion", () => ({ deleteChatCompletely: jest.fn() }));
jest.mock("@/lib/chatFiles", () => ({ deleteChatObjects: jest.fn() }));

const me = new ObjectId().toString();
const chatId = new ObjectId().toString();
const chats = { findOne: jest.fn() };
const participants = { findOne: jest.fn() };

function makeRes() {
  const res: { status: jest.Mock; json: jest.Mock; setHeader: jest.Mock } = {
    status: jest.fn(() => res),
    json: jest.fn(() => res),
    setHeader: jest.fn(),
  };
  return res;
}
async function del(query: Record<string, unknown>) {
  const res = makeRes();
  await handler({ method: "DELETE", query, cookies: { velo_12: "token" } } as never, res as never);
  return res;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockInit.mockResolvedValue(mockDb);
  (verifyToken as jest.Mock).mockResolvedValue({ _id: me, exp: 9999999999 });
  mockDb.chats.mockReturnValue(chats);
  mockDb.chatParticipants.mockReturnValue(participants);
  chats.findOne.mockResolvedValue({ _id: new ObjectId(chatId), chatType: "DM" });
  participants.findOne.mockResolvedValue({ _id: new ObjectId() });
});

describe("DELETE /api/chats", () => {
  it("removes the chat and everything that belongs to it, for a member of a DM", async () => {
    const res = await del({ id: chatId });
    expect(res.status).toHaveBeenCalledWith(204);
    expect(deleteChatCompletely).toHaveBeenCalledTimes(1);
    expect(deleteChatCompletely).toHaveBeenCalledWith(mockDb, chatId, { deleteObjects: deleteChatObjects });
  });

  it("lets a group's admin delete it, and nobody else", async () => {
    chats.findOne.mockResolvedValue({ _id: new ObjectId(chatId), chatType: "Group", adminIds: [me] });
    expect((await del({ id: chatId })).status).toHaveBeenCalledWith(204);

    chats.findOne.mockResolvedValue({ _id: new ObjectId(chatId), chatType: "Group", adminIds: ["someone-else"] });
    jest.mocked(deleteChatCompletely).mockClear();
    expect((await del({ id: chatId })).status).toHaveBeenCalledWith(403);
    expect(deleteChatCompletely).not.toHaveBeenCalled();
  });

  it("refuses someone who is not in the chat, and deletes nothing", async () => {
    participants.findOne.mockResolvedValue(null);
    expect((await del({ id: chatId })).status).toHaveBeenCalledWith(403);
    expect(deleteChatCompletely).not.toHaveBeenCalled();
  });

  it("answers 404 for a chat that does not exist and 400 for a bad id", async () => {
    chats.findOne.mockResolvedValue(null);
    expect((await del({ id: chatId })).status).toHaveBeenCalledWith(404);
    for (const id of ["nope", ["a", "b"], undefined, { $ne: "" }]) {
      expect((await del({ id })).status).toHaveBeenCalledWith(400);
    }
    expect(deleteChatCompletely).not.toHaveBeenCalled();
  });

  it("reports a failure instead of claiming success", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    jest.mocked(deleteChatCompletely).mockRejectedValueOnce(new Error("db down"));
    expect((await del({ id: chatId })).status).toHaveBeenCalledWith(500);
  });
});
