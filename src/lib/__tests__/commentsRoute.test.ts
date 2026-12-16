/** @jest-environment node */
import handle from "@/pages/api/comments/[postId]";

let findFilter: Record<string, unknown> | undefined;
let sortUsed: Record<string, number> | undefined;
let readable: boolean;
let hidden: boolean;
let userLookups: unknown[] = [];
const verifyToken = jest.fn();

jest.mock("@/lib/auth", () => ({ verifyToken: (...a: unknown[]) => verifyToken(...a) }));
let postLookups = 0;
jest.mock("@/lib/postAudience", () => ({
  // One lookup answers "exists", "hidden" and "readable" together.
  loadPostForViewer: async () => {
    postLookups++;
    return readable && !hidden ? { PostID: "p1" } : null;
  },
}));
jest.mock("@/lib/hiddenAuthors", () => ({
  // Signed in: blocked and muted authors (and private accounts not followed). Signed out: private accounts.
  getUnseeableAuthorIds: async (_db: unknown, viewerId?: string) => (viewerId ? ["blocked1", "muted1"] : ["private1"]),
  excludeAuthors: (ids: string[]) => (ids.length ? { UserId: { $nin: ids } } : {}),
}));
jest.mock("@/lib/postAuthors", () => ({ withAuthors: async (_db: unknown, rows: unknown[]) => rows }));
jest.mock("@/lib/apiUtils", () => ({ addInteractionFlags: async () => undefined }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return {
        users: () => ({
          findOne: async (...args: unknown[]) => {
            userLookups.push(args);
            return { _id: { toString: () => "viewer1" } };
          },
        }),
        postsComments: () => ({
          find: (filter: Record<string, unknown>) => {
            findFilter = filter;
            return {
              sort: (by: Record<string, number>) => {
                sortUsed = by;
                return { skip: () => ({ limit: () => ({ toArray: async () => [{ PostID: "c1", UserId: "u2" }] }) }) };
              },
            };
          },
        }),
      };
    }
  },
}));

function call(cookies: Record<string, string> = {}, extraQuery: Record<string, string> = {}) {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() };
  return handle({ method: "POST", query: { postId: "p1", ...extraQuery }, cookies } as never, res as never).then(() => ({
    status: res.status.mock.calls[0]?.[0],
    body: res.json.mock.calls[0]?.[0],
  }));
}

beforeEach(() => {
  findFilter = undefined;
  sortUsed = undefined;
  postLookups = 0;
  userLookups = [];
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

it("keeps private accounts' replies from an anonymous viewer, and nothing else", async () => {
  await call();
  expect(findFilter).toMatchObject({ UserId: { $nin: ["private1"] } });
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

it("reads the post once, however many questions are asked of it", async () => {
  await call({ velo_12: "tok" });
  expect(postLookups).toBe(1);
});

it("loads only the viewer's id, not the whole account", async () => {
  await call({ velo_12: "tok" });
  expect(userLookups[0]).toEqual([expect.anything(), { projection: { _id: 1 } }]);
});

describe("comment order", () => {
  it("lists the newest first unless asked otherwise", async () => {
    await call();
    expect(sortUsed).toEqual({ TimeOfPost: -1 });
  });

  it("reads a conversation from its start with order=asc (replies)", async () => {
    await call({}, { order: "asc" });
    expect(sortUsed).toEqual({ TimeOfPost: 1 });
  });

  it("treats any other value as the default", async () => {
    await call({}, { order: "sideways" });
    expect(sortUsed).toEqual({ TimeOfPost: -1 });
  });
});
