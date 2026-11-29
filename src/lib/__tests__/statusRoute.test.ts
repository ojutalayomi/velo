/** @jest-environment node */
import { ObjectId } from "mongodb";

import handler, { MAX_AVATARS } from "@/pages/api/status";

let verifyResult: unknown;
let blocks: { blockerId: string; blockedId: string }[];
let userDocs: { displayPicture?: string }[];
const calls: { filter?: Record<string, unknown>; skip?: number; limit?: number } = {};
const usersFind = jest.fn();

jest.mock("@/lib/auth", () => ({ verifyToken: async () => verifyResult }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return {
        users: () => ({ find: usersFind }),
        blockedUsers: () => ({ find: () => ({ toArray: async () => blocks }) }),
      };
    }
  },
}));

const ME = new ObjectId().toString();
const BLOCKED = new ObjectId().toString();

function makeRes() {
  const res: { status: jest.Mock; json: jest.Mock } = { status: jest.fn(() => res), json: jest.fn(() => res) };
  return res;
}
async function get(query: Record<string, string> = {}, cookie?: string) {
  const res = makeRes();
  await handler({ method: "GET", query, cookies: cookie ? { velo_12: cookie } : {} } as never, res as never);
  return res;
}
const body = (res: ReturnType<typeof makeRes>) => res.json.mock.calls[0][0];

beforeEach(() => {
  verifyResult = null;
  blocks = [];
  userDocs = [{ displayPicture: "https://x/a.png" }, {}];
  usersFind.mockReset().mockImplementation((filter: Record<string, unknown>) => {
    calls.filter = filter;
    const c: Record<string, unknown> = {
      sort: () => c,
      skip: (n: number) => ((calls.skip = n), c),
      limit: (n: number) => ((calls.limit = n), c),
      project: () => c,
      toArray: async () => userDocs,
    };
    return c;
  });
});

describe("GET /api/status", () => {
  it("answers visitors with pictures only", async () => {
    const res = await get();
    expect(body(res).data).toEqual(["https://x/a.png", ""]);
  });

  it("leaves out accounts that were never confirmed or are suspended", async () => {
    await get();
    expect(calls.filter).toMatchObject({ suspended: { $ne: true }, isEmailConfirmed: { $ne: false } });
  });

  it("hides, for a signed-in viewer, anyone they blocked or who blocked them", async () => {
    verifyResult = { _id: ME };
    blocks = [{ blockerId: ME, blockedId: BLOCKED }];
    await get({}, "token");
    const ids = ((calls.filter!._id as { $nin: ObjectId[] }).$nin).map(String);
    expect(ids).toEqual([BLOCKED]);
  });

  it("adds no id filter for a visitor", async () => {
    await get();
    expect(calls.filter!._id).toBeUndefined();
  });

  it("stops after a fixed number of avatars, so the list cannot be walked end to end", async () => {
    usersFind.mockClear();
    const res = await get({ skip: String(MAX_AVATARS) });
    expect(body(res)).toMatchObject({ data: [], pagination: { hasMore: false } });
    expect(usersFind).not.toHaveBeenCalled();
  });

  it("never reads past the cap on the last page", async () => {
    userDocs = Array.from({ length: 21 }, () => ({ displayPicture: "p" }));
    const res = await get({ skip: String(MAX_AVATARS - 20), limit: "80" });
    expect(calls.limit).toBe(21); // 20 left, plus one to see whether there is more
    expect(body(res).data).toHaveLength(20);
    expect(body(res).pagination.hasMore).toBe(false);
  });

  it("reports more pages while below the cap", async () => {
    userDocs = Array.from({ length: 11 }, () => ({ displayPicture: "p" }));
    const res = await get({ limit: "10" });
    expect(body(res).pagination.hasMore).toBe(true);
  });

  it("only answers GET", async () => {
    const res = makeRes();
    await handler({ method: "POST", query: {}, cookies: {} } as never, res as never);
    expect(res.status).toHaveBeenCalledWith(405);
  });
});
