/** @jest-environment node */
import handle from "@/pages/api/reports";

const ME = "64b7f0c2a1b2c3d4e5f60718";
const AUTHOR = "64b7f0c2a1b2c3d4e5f60999";
const INNOCENT = "64b7f0c2a1b2c3d4e5f60aaa";
const GROUP = "64b7f0c2a1b2c3d4e5f60bbb";

let posts: Record<string, Record<string, unknown>>;
let users: Set<string>;
let groups: Set<string>;
let members: Set<string>;
let hidden: Set<string>;
let readable: boolean;
let reports: Record<string, unknown>[];
let throttle: Map<string, number>;
const verifyToken = jest.fn();

jest.mock("@/lib/auth", () => ({ verifyToken: (...a: unknown[]) => verifyToken(...a) }));
jest.mock("@/lib/postAudience", () => ({
  canViewerReadThread: async () => readable,
  isPostHidden: async (_db: unknown, id: string) => hidden.has(id),
}));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      const client = {};
      const find = (f: { PostID: string }) => posts[f.PostID] ?? null;
      return {
        posts: () => ({ findOne: async (f: { PostID: string }) => find(f) }),
        postsComments: () => ({ findOne: async () => null }),
        postsShares: () => ({ findOne: async () => null }),
        users: () => ({ findOne: async (f: { _id: { toString(): string } }) => (users.has(f._id.toString()) ? { _id: f._id } : null) }),
        chats: () => ({ findOne: async (f: { _id: { toString(): string } }) => (groups.has(f._id.toString()) ? { _id: f._id } : null) }),
        chatParticipants: () => ({ findOne: async (f: { chatId: string; userId: string }) => (members.has(`${f.chatId}:${f.userId}`) ? { _id: 1 } : null) }),
        getDb: async () => ({
          client,
          databaseName: "t",
          collection: (name: string) =>
            name === "Reports"
              ? {
                  findOne: async (f: Record<string, unknown>) => reports.find((r) => r.reporterId === f.reporterId && r.type === f.type && r.targetId === f.targetId) ?? null,
                  insertOne: async (doc: Record<string, unknown>) => void reports.push(doc),
                }
              : {
                  createIndex: async () => "ok",
                  findOneAndUpdate: async (f: { _id: string; count: { $lt: number } }) => {
                    const n = throttle.get(f._id) ?? 0;
                    if (n >= f.count.$lt) throw Object.assign(new Error("dup"), { code: 11000 });
                    throttle.set(f._id, n + 1);
                    return { count: n + 1 };
                  },
                },
        }),
      };
    }
  },
}));

function call(body: unknown, cookies: Record<string, string> = { velo_12: "tok" }) {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() };
  return handle({ method: "POST", body, cookies } as never, res as never).then(() => ({
    status: res.status.mock.calls[0]?.[0] ?? 200,
    body: res.json.mock.calls[0]?.[0],
    res,
  }));
}
const reportPost = (over: Record<string, unknown> = {}) => call({ type: "post", targetId: "p1", reason: "spam", ...over });

beforeEach(() => {
  process.env.JWT_SECRET = "test-secret";
  posts = { p1: { PostID: "p1", UserId: AUTHOR } };
  users = new Set([AUTHOR]);
  groups = new Set([GROUP]);
  members = new Set([`${GROUP}:${ME}`]);
  hidden = new Set();
  readable = true;
  reports = [];
  throttle = new Map();
  verifyToken.mockReset();
  verifyToken.mockResolvedValue({ _id: ME });
});

it("records who the report is about from the post itself, not from the request", async () => {
  const out = await reportPost({ targetUserId: INNOCENT });
  expect(out.status).toBe(201);
  expect(reports).toHaveLength(1);
  expect(reports[0]).toMatchObject({ type: "post", targetId: "p1", targetUserId: AUTHOR, reporterId: ME });
  expect(JSON.stringify(reports)).not.toContain(INNOCENT);
});

it("records the reported account for a user report, ignoring a made-up one", async () => {
  const out = await call({ type: "user", targetId: AUTHOR, targetUserId: INNOCENT, reason: "harassment" });
  expect(out.status).toBe(201);
  expect(reports[0]).toMatchObject({ type: "user", targetId: AUTHOR, targetUserId: AUTHOR });
});

it("refuses a report about something that does not exist, with no record", async () => {
  expect((await reportPost({ targetId: "nope" })).status).toBe(404);
  expect((await call({ type: "user", targetId: INNOCENT, reason: "spam" })).status).toBe(404);
  expect(reports).toHaveLength(0);
});

it("treats a post you cannot read, or that is hidden, as missing — the same answer as no post", async () => {
  const missing = await reportPost({ targetId: "nope" });
  readable = false;
  const unreadable = await reportPost();
  readable = true;
  hidden.add("p1");
  const hiddenOne = await reportPost();
  expect(unreadable).toMatchObject({ status: missing.status, body: missing.body });
  expect(hiddenOne).toMatchObject({ status: missing.status, body: missing.body });
  expect(reports).toHaveLength(0);
});

it("will not take a report on your own post", async () => {
  posts.p1.UserId = ME;
  expect((await reportPost()).status).toBe(400);
  expect(reports).toHaveLength(0);
});

it("only takes group reports from members, and only for real groups", async () => {
  expect((await call({ type: "group", targetId: GROUP, reason: "spam" })).status).toBe(201);
  members.clear();
  expect((await call({ type: "group", targetId: GROUP, reason: "other" })).status).toBe(403);
  members.add(`${INNOCENT}:${ME}`); // a member of something that is not a group
  expect((await call({ type: "group", targetId: INNOCENT, reason: "spam" })).status).toBe(404);
});

it("does not file the same report twice", async () => {
  await reportPost();
  expect(await reportPost()).toMatchObject({ status: 200, body: { message: "Already reported" } });
  expect(reports).toHaveLength(1);
});

it("caps how many reports one account can file in an hour", async () => {
  const statuses: number[] = [];
  for (let i = 0; i < 12; i++) {
    posts[`q${i}`] = { PostID: `q${i}`, UserId: AUTHOR };
    statuses.push((await reportPost({ targetId: `q${i}` })).status);
  }
  expect(statuses.slice(0, 10)).toEqual(Array(10).fill(201));
  expect(statuses.slice(10)).toEqual([429, 429]);
  expect(reports).toHaveLength(10);
});

it("keeps one account's limit from affecting another", async () => {
  for (let i = 0; i < 11; i++) await reportPost({ targetId: "p1" });
  verifyToken.mockResolvedValue({ _id: INNOCENT });
  expect((await reportPost()).status).toBe(201);
});

it("validates the body and the session", async () => {
  expect((await call({ type: "post", targetId: "p1", reason: "nope" })).status).toBe(400);
  expect((await call({ type: "user", targetId: "not-an-id", reason: "spam" })).status).toBe(400);
  expect((await call({ type: "post", targetId: "p1", reason: "spam" }, {})).status).toBe(401);
  verifyToken.mockRejectedValue(new Error("bad"));
  expect((await reportPost()).status).toBe(401);
});
