/** @jest-environment node */
import handle from "@/pages/api/posts/scheduled";

const find = jest.fn();
const findOne = jest.fn();
const deleteOne = jest.fn();
const updateOne = jest.fn();
let session: { _id: string } | null = { _id: "me" };

jest.mock("@/lib/auth", () => ({ verifyToken: async () => session }));
jest.mock("@/lib/postAuthors", () => ({ withAuthors: async (_db: unknown, rows: unknown[]) => rows }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { posts: () => ({ find, findOne, deleteOne, updateOne }) };
    }
  },
}));

function call(method: string, init: { body?: unknown; query?: Record<string, string> } = {}) {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() };
  const req = { method, cookies: { velo_12: "token" }, body: init.body, query: init.query ?? {} };
  return handle(req as never, res as never).then(() => res);
}

const soon = () => new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();

beforeEach(() => {
  [find, findOne, deleteOne, updateOne].forEach((m) => m.mockReset());
  session = { _id: "me" };
  jest.spyOn(console, "error").mockImplementation(() => {});
});

describe("scheduled posts route", () => {
  it("needs a signed-in user", async () => {
    session = null;
    expect((await call("GET")).status).toHaveBeenCalledWith(401);
  });

  it("lists only the caller's unpublished posts, soonest first", async () => {
    const toArray = jest.fn().mockResolvedValue([{ PostID: "p1" }]);
    const limit = jest.fn().mockReturnValue({ toArray });
    const sort = jest.fn().mockReturnValue({ limit });
    find.mockReturnValue({ sort });
    const res = await call("GET");
    expect(find).toHaveBeenCalledWith(expect.objectContaining({ UserId: "me", scheduledFor: { $exists: true } }));
    expect(sort).toHaveBeenCalledWith({ scheduledFor: 1 });
    expect(res.json).toHaveBeenCalledWith({ data: [{ PostID: "p1" }] });
  });

  it("cancels only the caller's own scheduled post", async () => {
    deleteOne.mockResolvedValue({ deletedCount: 1 });
    const res = await call("DELETE", { query: { id: "p1" } });
    expect(deleteOne).toHaveBeenCalledWith(expect.objectContaining({ PostID: "p1", UserId: "me", scheduledFor: { $exists: true } }));
    expect(res.status).toHaveBeenCalledWith(200);

    deleteOne.mockResolvedValue({ deletedCount: 0 });
    expect((await call("DELETE", { query: { id: "someone-elses" } })).status).toHaveBeenCalledWith(404);
  });

  it("changes the time, and moves the sort time with it", async () => {
    findOne.mockResolvedValue({ PostID: "p1" });
    const when = soon();
    const res = await call("PATCH", { body: { id: "p1", scheduledFor: when } });
    expect(updateOne).toHaveBeenCalledWith(expect.anything(), { $set: { scheduledFor: when, TimeOfPost: when } });
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("refuses a bad time, a missing post and a poll that would close first", async () => {
    expect((await call("PATCH", { body: { id: "p1", scheduledFor: "yesterday" } })).status).toHaveBeenCalledWith(400);
    findOne.mockResolvedValue(null);
    expect((await call("PATCH", { body: { id: "p1", scheduledFor: soon() } })).status).toHaveBeenCalledWith(404);
    findOne.mockResolvedValue({ PostID: "p1", Poll: { expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString() } });
    expect((await call("PATCH", { body: { id: "p1", scheduledFor: soon() } })).status).toHaveBeenCalledWith(400);
    expect(updateOne).not.toHaveBeenCalled();
  });

  it("allows nothing else", async () => {
    expect((await call("POST")).status).toHaveBeenCalledWith(405);
  });
});
