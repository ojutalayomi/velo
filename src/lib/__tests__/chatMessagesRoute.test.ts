/** @jest-environment node */
import handler from "@/pages/api/chats/messages";

let member = true;
let windowResult: unknown[] | null = [{ _id: "m1" }];
let tokenUser: string | null = "me";

jest.mock("@/lib/auth", () => ({ verifyToken: jest.fn(async () => (tokenUser ? { _id: tokenUser } : null)) }));
jest.mock("@/lib/mongodb", () => ({ MongoDBClient: jest.fn().mockImplementation(() => ({ init: async () => ({}) })) }));
jest.mock("@/lib/chatMembership", () => ({ isChatMember: jest.fn(async () => member) }));
jest.mock("@/lib/chatMessageWindow", () => ({ loadWindowAround: jest.fn(async () => windowResult) }));

const run = async (query: Record<string, string>, method = "GET") => {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() };
  await handler({ method, query, cookies: { velo_12: "t" } } as never, res as never);
  return res;
};

beforeEach(() => {
  member = true;
  windowResult = [{ _id: "m1" }];
  tokenUser = "me";
});

describe("GET /api/chats/messages", () => {
  it("refuses the signed-out, non-members and incomplete requests", async () => {
    tokenUser = null;
    expect((await run({ chatId: "c", around: "m" })).status).toHaveBeenCalledWith(401);
    tokenUser = "me";
    expect((await run({ chatId: "c" })).status).toHaveBeenCalledWith(400);
    member = false;
    expect((await run({ chatId: "c", around: "m" })).status).toHaveBeenCalledWith(403);
    expect((await run({ chatId: "c", around: "m" }, "POST")).status).toHaveBeenCalledWith(405);
  });

  it("returns the window, or 404 when the message is not in that chat", async () => {
    const ok = await run({ chatId: "c", around: "m" });
    expect(ok.status).toHaveBeenCalledWith(200);
    expect(ok.json).toHaveBeenCalledWith({ messages: [{ _id: "m1" }] });
    windowResult = null;
    expect((await run({ chatId: "c", around: "m" })).status).toHaveBeenCalledWith(404);
  });
});
