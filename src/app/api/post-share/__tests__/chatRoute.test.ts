/**
 * @jest-environment node
 */
import { ObjectId } from "mongodb";

import { POST } from "@/app/api/post-share/chat/route";
import { loadPostForViewer } from "@/lib/postAudience";
import { emitSequenceViaSocketServer } from "@/lib/socket";
import { getAuthenticatedUserId } from "@/lib/statusServer";

const participants = { findOne: jest.fn() };
const chats = { findOne: jest.fn() };
const users = { findOne: jest.fn() };
const mockDb = { chatParticipants: () => participants, chats: () => chats, users: () => users };
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: jest.fn().mockImplementation(() => ({ init: jest.fn().mockResolvedValue(mockDb) })),
}));
jest.mock("@/lib/postAudience", () => ({ loadPostForViewer: jest.fn() }));
jest.mock("@/lib/socket", () => ({ emitSequenceViaSocketServer: jest.fn() }));
jest.mock("@/lib/statusServer", () => ({ getAuthenticatedUserId: jest.fn() }));

const me = new ObjectId().toString();
const friend = new ObjectId().toString();
const postId = new ObjectId().toString();
const dmId = new ObjectId().toString();
const groupId = new ObjectId().toString();

const req = (body: unknown) =>
  new Request("https://velo.example/api/post-share/chat", { method: "POST", body: JSON.stringify(body) });
const publicPost = { Type: "post", Visibility: "everyone", Image: ["https://post-s.s3.amazonaws.com/a.mp4"] };

/** Which chat each id is, and who else is in it. */
function setChats(table: Record<string, { chat: Record<string, unknown> | null; member?: boolean; other?: string }>) {
  chats.findOne.mockImplementation(async ({ _id }: { _id: ObjectId }) => table[String(_id)]?.chat ?? null);
  participants.findOne.mockImplementation(async (query: { chatId: string; userId: string | { $ne: string } }) => {
    const entry = table[query.chatId];
    if (!entry) return null;
    if (typeof query.userId === "object") return entry.other ? { userId: entry.other } : null;
    return entry.member === false ? null : { _id: 1 };
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  process.env.NEXT_PUBLIC_BASE_URL = "https://velo.example/";
  (getAuthenticatedUserId as jest.Mock).mockResolvedValue(me);
  (loadPostForViewer as jest.Mock).mockResolvedValue(publicPost);
  (emitSequenceViaSocketServer as jest.Mock).mockResolvedValue(undefined);
  users.findOne.mockResolvedValue({ name: "Me", username: "me", displayPicture: "d.png", verified: false });
  setChats({
    [dmId]: { chat: { chatType: "DM" }, other: friend },
    [groupId]: { chat: { chatType: "Group", onlyAdminsCanSend: false, adminIds: [] } },
  });
});

describe("POST /api/post-share/chat", () => {
  it("needs sign-in and valid input", async () => {
    (getAuthenticatedUserId as jest.Mock).mockResolvedValueOnce(null);
    expect((await POST(req({ postId, chatIds: [dmId] }))).status).toBe(401);
    expect((await POST(req({ postId: "x", chatIds: [dmId] }))).status).toBe(400);
    expect((await POST(req({ postId, chatIds: "nope" }))).status).toBe(400);
    expect((await POST(req({ postId, chatIds: [] }))).status).toBe(400);
    expect((await POST(req({ postId, chatIds: ["nope"] }))).status).toBe(400);
  });

  it("allows up to five chats", async () => {
    const six = Array.from({ length: 6 }, () => new ObjectId().toString());
    const res = await POST(req({ postId, chatIds: six }));
    expect(res.status).toBe(400);
    expect((await res.json()).message).toMatch(/up to 5 chats/);
    expect(emitSequenceViaSocketServer).not.toHaveBeenCalled();
  });

  it("answers 404 for a post the person can't read, 422 for one that isn't public", async () => {
    (loadPostForViewer as jest.Mock).mockResolvedValueOnce(null);
    expect((await POST(req({ postId, chatIds: [dmId] }))).status).toBe(404);
    (loadPostForViewer as jest.Mock).mockResolvedValueOnce({ ...publicPost, Visibility: "friends" });
    expect((await POST(req({ postId, chatIds: [dmId] }))).status).toBe(422);
    expect(emitSequenceViaSocketServer).not.toHaveBeenCalled();
  });

  it("sends the reel link as a text message: to the other person in a DM, to the group's id in a group", async () => {
    const res = await POST(req({ postId, chatIds: [dmId, groupId, dmId] }));
    expect(res.status).toBe(200);
    expect((await res.json()).data.results).toEqual([
      { chatId: dmId, ok: true },
      { chatId: groupId, ok: true },
    ]);

    const [userArg, events] = (emitSequenceViaSocketServer as jest.Mock).mock.calls[0];
    expect(userArg).toBe(me);
    expect(events).toHaveLength(2);
    expect(events.every((e: { event: string }) => e.event === "chatMessage")).toBe(true);

    const [dm, group] = events.map((e: { payload: Record<string, unknown> }) => e.payload);
    const link = `https://velo.example/explore/reel?start=${postId}`;
    expect(dm).toMatchObject({ chatId: dmId, receiverId: friend, chatType: "DM", messageType: "Text", content: link });
    expect(group).toMatchObject({ chatId: groupId, receiverId: groupId, chatType: "Group", content: link });
    expect(dm.sender).toMatchObject({ id: me, username: "me" });
    expect(dm._id).not.toBe(group._id);
  });

  it("falls back to the request's own address when no site address is configured", async () => {
    delete process.env.NEXT_PUBLIC_BASE_URL;
    await POST(req({ postId, chatIds: [dmId] }));
    const events = (emitSequenceViaSocketServer as jest.Mock).mock.calls[0][1];
    expect(events[0].payload.content).toBe(`https://velo.example/explore/reel?start=${postId}`);
  });

  it("messages yourself in a chat with only you in it", async () => {
    setChats({ [dmId]: { chat: { chatType: "DM" } } });
    await POST(req({ postId, chatIds: [dmId] }));
    expect((emitSequenceViaSocketServer as jest.Mock).mock.calls[0][1][0].payload.receiverId).toBe(me);
  });

  it("skips chats the person isn't in, or can't post in, and reports each", async () => {
    const stranger = new ObjectId().toString();
    const announce = new ObjectId().toString();
    setChats({
      [dmId]: { chat: { chatType: "DM" }, other: friend },
      [stranger]: { chat: { chatType: "DM" }, member: false },
      [announce]: { chat: { chatType: "Group", onlyAdminsCanSend: true, adminIds: ["someone-else"] } },
    });
    const res = await POST(req({ postId, chatIds: [dmId, stranger, announce] }));
    expect(res.status).toBe(200);
    const { results } = (await res.json()).data;
    // In the order they were asked for.
    expect(results).toEqual([
      { chatId: dmId, ok: true },
      { chatId: stranger, ok: false, error: "You are not a member of this chat" },
      { chatId: announce, ok: false, error: "Only admins can send messages in this chat" },
    ]);
    expect((emitSequenceViaSocketServer as jest.Mock).mock.calls[0][1]).toHaveLength(1);
  });

  it("is a 403 with the reason when nothing could be sent, and sends nothing", async () => {
    const stranger = new ObjectId().toString();
    setChats({ [stranger]: { chat: { chatType: "DM" }, member: false } });
    const res = await POST(req({ postId, chatIds: [stranger] }));
    expect(res.status).toBe(403);
    expect((await res.json()).message).toBe("You are not a member of this chat");
    expect(emitSequenceViaSocketServer).not.toHaveBeenCalled();
  });

  it("reports a 502 when the socket server can't be reached", async () => {
    (emitSequenceViaSocketServer as jest.Mock).mockRejectedValue(new Error("down"));
    jest.spyOn(console, "error").mockImplementation(() => {});
    expect((await POST(req({ postId, chatIds: [dmId] }))).status).toBe(502);
  });
});
