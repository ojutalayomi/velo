/** @jest-environment node */
import handle from "@/pages/api/post/[id]/shares";

const readable = { $and: [{ marker: "readable-for-viewer" }] };
const postsShares = { findOne: jest.fn(), find: jest.fn() };
const verifyToken = jest.fn();
const canRead = jest.fn();
const readablePostsFilter = jest.fn();
let findFilter: Record<string, unknown> | undefined;

jest.mock("@/lib/auth", () => ({ verifyToken: (...a: unknown[]) => verifyToken(...a) }));
jest.mock("@/lib/postAudience", () => ({
  canViewerReadThread: (...a: unknown[]) => canRead(...a),
  readablePostsFilter: (...a: unknown[]) => readablePostsFilter(...a),
}));
jest.mock("@/lib/hiddenAuthors", () => ({
  getHiddenAuthorIds: async () => ["blocked1"],
  excludeAuthors: (ids: string[]) => (ids.length ? { UserId: { $nin: ids } } : {}),
}));
jest.mock("@/lib/postAuthors", () => ({ withAuthors: async (_db: unknown, rows: unknown[]) => rows }));
jest.mock("@/lib/apiUtils", () => ({ addInteractionFlags: async () => undefined }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return {
        posts: () => ({ findOne: async (f: Record<string, unknown>) => (f.PostID === "p1" ? { PostID: "p1", UserId: "author" } : null) }),
        postsComments: () => ({ findOne: async () => null }),
        postsShares: () => ({
          findOne: async () => null,
          find: (filter: Record<string, unknown>) => {
            findFilter = filter;
            return { sort: () => ({ skip: () => ({ limit: () => ({ toArray: async () => [{ PostID: "q1", UserId: "u2" }] }) }) }) };
          },
        }),
        users: () => ({ find: () => ({ toArray: async () => [] }) }),
        followers: () => ({ find: () => ({ toArray: async () => [] }) }),
      };
    }
  },
}));

function call(query: Record<string, unknown>, cookies: Record<string, string> = {}) {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() };
  return handle({ method: "GET", query, cookies } as never, res as never).then(() => res);
}

beforeEach(() => {
  findFilter = undefined;
  [verifyToken, canRead, readablePostsFilter, postsShares.findOne, postsShares.find].forEach((m) => m.mockReset());
  canRead.mockResolvedValue(true);
  readablePostsFilter.mockResolvedValue(readable);
});

it("lists only the quotes this viewer may read, not every quote of a readable post", async () => {
  verifyToken.mockResolvedValue({ _id: "viewer1" });
  await call({ id: "p1", type: "quotes" }, { velo_12: "tok" });
  expect(readablePostsFilter).toHaveBeenCalledWith(expect.anything(), "viewer1");
  expect(findFilter).toMatchObject({
    OriginalPostId: "p1",
    Type: "quote",
    hidden: { $ne: true },
    UserId: { $nin: ["blocked1"] },
    ...readable,
  });
});

it("applies the audience filter to an anonymous viewer too", async () => {
  await call({ id: "p1", type: "quotes" });
  expect(readablePostsFilter).toHaveBeenCalledWith(expect.anything(), undefined);
  expect(findFilter).toMatchObject({ ...readable, hidden: { $ne: true } });
  expect(findFilter).not.toHaveProperty("UserId");
});

it("filters reposts the same way", async () => {
  await call({ id: "p1", type: "reposts" });
  expect(findFilter).toMatchObject({ Type: "repost", ...readable });
});

it("still refuses a post the viewer cannot read, and one that does not exist", async () => {
  canRead.mockResolvedValue(false);
  expect((await call({ id: "p1", type: "quotes" })).status).toHaveBeenCalledWith(404);
  canRead.mockResolvedValue(true);
  expect((await call({ id: "missing", type: "quotes" })).status).toHaveBeenCalledWith(404);
});
