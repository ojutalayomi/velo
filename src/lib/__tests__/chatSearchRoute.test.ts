/** @jest-environment node */
import handler from "@/pages/api/chats/search";

const find = jest.fn();
const messageCursor = { sort: jest.fn(), skip: jest.fn(), limit: jest.fn(), maxTimeMS: jest.fn(), toArray: jest.fn() };
let memberships: { chatId: string }[] = [];
let docs: Record<string, unknown>[] = [];
let tokenUser: string | null = "me";

jest.mock("@/lib/auth", () => ({ verifyToken: jest.fn(async () => (tokenUser ? { _id: tokenUser } : null)) }));
jest.mock("@/lib/blocks", () => ({ getBlockedUserIds: jest.fn(async () => ["blocked1"]) }));
jest.mock("@/lib/messageSender", () => ({ withSenders: jest.fn(async (_db: unknown, rows: unknown[]) => rows) }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: jest.fn().mockImplementation(() => ({
    init: async () => ({
      chatParticipants: () => ({ find: () => ({ toArray: async () => memberships }) }),
      chatMessages: () => ({ find }),
    }),
  })),
}));

const run = async (query: Record<string, string>, method = "GET", cookie: string | undefined = "t") => {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() };
  await handler({ method, query, cookies: cookie ? { velo_12: cookie } : {} } as never, res as never);
  return res;
};

beforeEach(() => {
  tokenUser = "me";
  memberships = [{ chatId: "c1" }, { chatId: "c2" }];
  docs = [];
  find.mockReset().mockReturnValue(messageCursor);
  for (const key of ["sort", "skip", "limit", "maxTimeMS"] as const) messageCursor[key].mockReset().mockReturnValue(messageCursor);
  messageCursor.toArray.mockReset().mockImplementation(async () => docs);
});

describe("GET /api/chats/search", () => {
  it("needs a signed-in caller, a GET and a usable query", async () => {
    tokenUser = null;
    expect((await run({ q: "hello" })).status).toHaveBeenCalledWith(401);
    tokenUser = "me";
    expect((await run({ q: "hello" }, "POST")).status).toHaveBeenCalledWith(405);
    expect((await run({ q: "h" })).status).toHaveBeenCalledWith(400);
    expect((await run({})).status).toHaveBeenCalledWith(400);
    expect(find).not.toHaveBeenCalled();
  });

  it("searches only the caller's chats, with blocked senders left out and paging bounded", async () => {
    docs = [{ _id: "m1", chatId: "c1", content: "hello there", timestamp: "2026-01-01", sender: { id: "u2", name: "Bo" } }];
    const res = await run({ q: "hello", skip: "999999" });
    expect(res.status).toHaveBeenCalledWith(200);
    const filter = find.mock.calls[0][0];
    expect(filter.chatId).toEqual({ $in: ["c1", "c2"] });
    expect(filter["sender.id"]).toEqual({ $nin: ["blocked1"] });
    expect(messageCursor.skip).toHaveBeenCalledWith(200); // capped
    expect(messageCursor.maxTimeMS).toHaveBeenCalled();
    const body = res.json.mock.calls[0][0];
    expect(body.results).toHaveLength(1);
    expect(body.results[0]).toMatchObject({ _id: "m1", chatId: "c1", content: "hello there" });
  });

  it("can be limited to one chat, and finds nothing in a chat the caller is not in", async () => {
    docs = [];
    await run({ q: "hello", chatId: "c2" });
    expect(find.mock.calls[0][0].chatId).toEqual({ $in: ["c2"] });
    find.mockClear();
    const res = await run({ q: "hello", chatId: "someone-elses" });
    expect(res.json.mock.calls[0][0].results).toEqual([]);
    expect(find).not.toHaveBeenCalled();
  });

  it("returns nothing, without querying messages, when the caller is in no chat", async () => {
    memberships = [];
    const res = await run({ q: "hello" });
    expect(res.json.mock.calls[0][0].results).toEqual([]);
    expect(find).not.toHaveBeenCalled();
  });

  it("says whether there is another page", async () => {
    docs = Array.from({ length: 21 }, (_, i) => ({ _id: `m${i}`, chatId: "c1", content: "hello", timestamp: "t", sender: { id: "u" } }));
    const body = (await run({ q: "hello" })).json.mock.calls[0][0];
    expect(body.results).toHaveLength(20);
    expect(body.hasMore).toBe(true);
    expect(body.nextSkip).toBe(20);
  });
});
