/** @jest-environment node */
import { ObjectId } from "mongodb";

import { verifyToken } from "@/lib/auth";
import handler from "@/pages/api/chats";

const mockDb = { chats: jest.fn(), chatParticipants: jest.fn(), users: jest.fn() };
const mockInit = jest.fn();

jest.mock("@/lib/mongodb", () => ({ MongoDBClient: jest.fn().mockImplementation(() => ({ init: mockInit })) }));
jest.mock("@/lib/auth", () => ({ verifyToken: jest.fn() }));
jest.mock("@/lib/socket", () => ({ emitViaSocketServer: jest.fn(), emitSequenceViaSocketServer: jest.fn() }));

const me = new ObjectId().toString();
const chatId = new ObjectId().toString();
const OURS = "https://profile-display-images.s3.amazonaws.com/2026/g.png";
const chats = { findOne: jest.fn(), updateOne: jest.fn() };
const participants = { findOne: jest.fn() };

function makeRes() {
  const res: { status: jest.Mock; json: jest.Mock; setHeader: jest.Mock } = {
    status: jest.fn(() => res),
    json: jest.fn(() => res),
    setHeader: jest.fn(),
  };
  return res;
}
async function call(method: string, body: unknown, query: Record<string, unknown> = {}) {
  const res = makeRes();
  await handler({ method, body, query, cookies: { velo_12: "token" } } as never, res as never);
  return res;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockInit.mockResolvedValue(mockDb);
  (verifyToken as jest.Mock).mockResolvedValue({ _id: me, exp: 9999999999 });
  mockDb.chats.mockReturnValue(chats);
  mockDb.chatParticipants.mockReturnValue(participants);
  mockDb.users.mockReturnValue({ findOne: jest.fn().mockResolvedValue(null) });
  chats.findOne.mockResolvedValue({
    _id: new ObjectId(chatId), chatType: "Group", adminIds: [me], groupDisplayPicture: "https://old.example/legacy.png",
  });
  participants.findOne.mockResolvedValue({ _id: new ObjectId() });
});

describe("a group's picture", () => {
  it("cannot be changed to a link outside our storage", async () => {
    const res = await call("PUT", { groupDisplayPicture: "https://evil.example/pixel.png" }, { id: chatId });
    expect(res.status).toHaveBeenCalledWith(400);
    expect(chats.updateOne).not.toHaveBeenCalled();
  });

  it("can be changed to an upload of ours", async () => {
    const res = await call("PUT", { groupDisplayPicture: OURS }, { id: chatId });
    expect(res.status).not.toHaveBeenCalledWith(400);
    expect(chats.updateOne).toHaveBeenCalledWith(expect.anything(), { $set: { groupDisplayPicture: OURS } });
  });

  it("may be sent back unchanged, even if it is an old outside link", async () => {
    const res = await call("PUT", { groupDisplayPicture: "https://old.example/legacy.png", groupDescription: "x" }, { id: chatId });
    expect(res.status).not.toHaveBeenCalledWith(400);
  });

  it("is checked when a group is created", async () => {
    const res = await call("POST", { _id: chatId, chatType: "Group", participants: [], groupDisplayPicture: "https://evil.example/p.png" });
    expect(res.status).toHaveBeenCalledWith(400);
    expect(chats.findOne).not.toHaveBeenCalled();
  });
});
