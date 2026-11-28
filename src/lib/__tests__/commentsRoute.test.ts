/** @jest-environment node */
import handle from "@/pages/api/comments/[postId]";

let findFilter: Record<string, unknown> | undefined;
let readable: boolean;
let hidden: boolean;
const verifyToken = jest.fn();

jest.mock("@/lib/auth", () => ({ verifyToken: (...a: unknown[]) => verifyToken(...a) }));
jest.mock("@/lib/postAudience", () => ({
  canViewerReadPostId: async () => readable,
  isPostHidden: async () => hidden,
}));
jest.mock("@/lib/hiddenAuthors", () => ({
  getHiddenAuthorIds: async () => ["blocked1", "muted1"],
  excludeAuthors: (ids: string[]) => (ids.length ? { UserId: { $nin: ids } } : {}),
}));
jest.mock("@/lib/postAuthors", () => ({ withAuthors: async (_db: unknown, rows: unknown[]) => rows }));
jest.mock("@/lib/apiUtils", () => ({ addInteractionFlags: async () => undefined }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return {
        users: () => ({ findOne: async () => ({ _id: { toString: () => "viewer1" } }) }),
        postsComments: () => ({
          find: (filter: Record<string, unknown>) => {
            findFilter = filter;
            return { sort: () => ({ skip: () => ({ limit: () => ({ toArray: async () => [{ PostID: "c1", UserId: "u2" }] }) }) }) };
          },
        }),
      };
    }
  },
}));

function call(cookies: Record<string, string> = {}) {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() };
  return handle({ method: "POST", query: { postId: "p1" }, cookies } as never, res as never).then(() => ({
    status: res.status.mock.calls[0]?.[0],
    body: res.json.mock.calls[0]?.[0],
  }));
}

beforeEach(() => {
  findFilter = undefined;
  readable = true;
  hidden = false;
  verifyToken.mockReset();
  verifyToken.mockResolvedValue({ _id: "64b7f0c2a1b2c3d4e5f60718" });
});

it("leaves out replies an admin hid", async () => {
  await call();
  expect(findFilter).toMatchObject({ ParentId: "p1", hidden: { $ne: true } });
});

it("leaves out replies by people the signed-in viewer blocked or muted", async () => {
  await call({ velo_12: "tok" });
  expect(findFilter).toMatchObject({ hidden: { $ne: true }, UserId: { $nin: ["blocked1", "muted1"] } });
});

it("adds no author filter for an anonymous viewer", async () => {
  await call();
  expect(findFilter).not.toHaveProperty("UserId");
});

it("answers 404 when the post itself was hidden, or cannot be read", async () => {
  hidden = true;
  expect(await call()).toMatchObject({ status: 404 });
  hidden = false;
  readable = false;
  expect(await call()).toMatchObject({ status: 404 });
  expect(findFilter).toBeUndefined();
});

it("still returns the replies in the same shape", async () => {
  const out = await call({ velo_12: "tok" });
  expect(out.status).toBe(200);
  expect(out.body.data.comments).toEqual([{ PostID: "c1", UserId: "u2" }]);
  expect(out.body.data.message).toBe("Success");
});
