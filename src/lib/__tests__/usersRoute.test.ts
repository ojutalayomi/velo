/** @jest-environment node */
import { ObjectId } from "mongodb";

import handler from "@/pages/api/users";

let verifyResult: unknown;
let blocks: { blockerId: string; blockedId: string }[];
const aggregate = jest.fn();
const findOne = jest.fn();
const mockHasRequest = jest.fn();
jest.mock("@/lib/followRequests", () => ({ hasRequest: (...a: unknown[]) => mockHasRequest(...a) }));
const find = jest.fn();

jest.mock("@/lib/auth", () => ({ verifyToken: async () => verifyResult }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return {
        users: () => ({ aggregate: (p: unknown[]) => ({ toArray: async () => aggregate(p) }), findOne, find }),
        followers: () => ({ findOne: async () => null }),
        blockedUsers: () => ({ find: () => ({ toArray: async () => blocks }) }),
      };
    }
  },
}));

const ME = new ObjectId().toString();
const BLOCKED = new ObjectId().toString();
const userDoc = (over: Record<string, unknown> = {}) => ({
  _id: new ObjectId(), username: "ada", name: "Ada", email: "ada@example.com", password: "HASH",
  resetToken: "RESET", confirmationToken: "CONFIRM", signupNonceHash: "NONCE", ...over,
});

function makeRes() {
  const res: { status: jest.Mock; json: jest.Mock } = { status: jest.fn(() => res), json: jest.fn(() => res) };
  return res;
}
async function get(query: Record<string, string | string[]>, cookie?: string) {
  const res = makeRes();
  await handler({ method: "GET", query, cookies: cookie ? { velo_12: cookie } : {} } as never, res as never);
  return res;
}
const pipeline = () => aggregate.mock.calls[0][0] as Record<string, unknown>[];
const stage = (name: string) => pipeline().findIndex((s) => name in s);

beforeEach(() => {
  verifyResult = null;
  blocks = [];
  aggregate.mockReset().mockReturnValue([userDoc()]);
  findOne.mockReset().mockResolvedValue(userDoc());
  find.mockReset();
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe("suggestions dump", () => {
  it("is gone: getSuggestions on its own is just a request with no query", async () => {
    const res = await get({ getSuggestions: "true", limit: "100" });
    expect(res.status).toHaveBeenCalledWith(400);
    expect(find).not.toHaveBeenCalled();
    expect(aggregate).not.toHaveBeenCalled();
  });

  it("is ignored next to a real query: it never lists users in id order", async () => {
    await get({ query: "ada", getSuggestions: "true" });
    expect(find).not.toHaveBeenCalled();
    expect(stage("$search")).toBe(0);
  });
});

describe("looking up one person", () => {
  it("says when a private account has yet to answer a follow request", async () => {
    verifyResult = { _id: ME };
    const person = userDoc({ isPrivate: true });
    findOne.mockResolvedValue(person);
    mockHasRequest.mockResolvedValue(true);
    const res = await get({ query: String(person._id), search: "true" }, "cookie");
    expect(res.json.mock.calls[0][0].data[0]).toMatchObject({ isFollowing: false, isRequested: true });
    expect(mockHasRequest.mock.calls[0].slice(1)).toEqual([ME, String(person._id)]);
  });
});

describe("search by name", () => {
  it("only finds people who may be found, and does it before paging", async () => {
    await get({ query: "ad" });
    const match = pipeline()[stage("$match")].$match;
    expect(match).toMatchObject({ suspended: { $ne: true }, isEmailConfirmed: { $ne: false } });
    expect(stage("$match")).toBeLessThan(stage("$skip"));
    expect(stage("$search")).toBeLessThan(stage("$match"));
  });

  it("hides anyone the viewer blocked or who blocked them", async () => {
    verifyResult = { _id: ME };
    blocks = [{ blockerId: BLOCKED, blockedId: ME }];
    await get({ query: "ad" }, "token");
    const match = pipeline()[stage("$match")].$match as { _id: { $nin: ObjectId[] } };
    expect(match._id.$nin.map(String)).toEqual([BLOCKED]);
  });

  it("adds no id filter for a visitor", async () => {
    await get({ query: "ad" });
    expect((pipeline()[stage("$match")].$match as Record<string, unknown>)._id).toBeUndefined();
  });

  it("sends back only the public fields, never a hash, token or email", async () => {
    const res = await get({ query: "ad" });
    const sent = JSON.stringify(res.json.mock.calls[0][0]);
    for (const secret of ["HASH", "RESET", "CONFIRM", "NONCE", "ada@example.com"]) expect(sent).not.toContain(secret);
    expect(sent).toContain("ada");
  });
});

describe("look-up by id", () => {
  it("does not return an account that was never confirmed", async () => {
    await get({ query: new ObjectId().toString(), search: "true" });
    expect(findOne.mock.calls[0][0]).toMatchObject({ isEmailConfirmed: { $ne: false } });
  });

  it("answers 400 for something that is not an id", async () => {
    expect((await get({ query: "nope", search: "true" })).status).toHaveBeenCalledWith(400);
  });

  it("returns the profile when it exists", async () => {
    const res = await get({ query: new ObjectId().toString(), search: "true" });
    expect(res.status).toHaveBeenCalledWith(200);
  });
});

it("only answers GET", async () => {
  const res = makeRes();
  await handler({ method: "POST", query: {}, cookies: {} } as never, res as never);
  expect(res.status).toHaveBeenCalledWith(405);
});
