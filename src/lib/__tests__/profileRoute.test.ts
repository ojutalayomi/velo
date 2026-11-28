/** @jest-environment node */
import handle from "@/pages/api/users/[username]";

const findOne = jest.fn();
const followersFindOne = jest.fn();
const countDocuments = jest.fn();
const verifyToken = jest.fn();

jest.mock("@/lib/auth", () => ({ verifyToken: (...a: unknown[]) => verifyToken(...a) }));
jest.mock("@/lib/postAudience", () => ({ readablePostsFilter: async () => ({}) }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return {
        users: () => ({ findOne }),
        followers: () => ({ findOne: followersFindOne }),
        posts: () => ({ countDocuments }),
        postsShares: () => ({ countDocuments }),
      };
    }
  },
}));

const stored = {
  _id: { toString: () => "64b7f0c2a1b2c3d4e5f60718" },
  username: "ada", name: "Ada", bio: "hi", followers: 1, following: 2, verified: false, isPrivate: false,
  dob: "1994-03-05T00:00:00.000Z",
  email: "ada@example.com", passkeys: [{ credentialID: "x" }], role: "admin", lastLogin: "t", providers: {},
};

function call(query: Record<string, unknown>, cookies: Record<string, string> = {}) {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() };
  return handle({ method: "GET", query, cookies } as never, res as never).then(() => res);
}

beforeEach(() => {
  [findOne, followersFindOne, countDocuments, verifyToken].forEach((m) => m.mockReset());
  countDocuments.mockResolvedValue(2);
  followersFindOne.mockResolvedValue(null);
  // Behave like a real projection: only return what was asked for.
  findOne.mockImplementation(async (_filter: unknown, opts: { projection: Record<string, 1> }) =>
    Object.fromEntries(Object.entries(stored).filter(([k]) => opts.projection[k]))
  );
});

it("asks the database only for public fields", async () => {
  await call({ username: "ada" });
  const projection = findOne.mock.calls[0][1].projection;
  for (const secret of ["email", "password", "passkeys", "role", "lastLogin", "providers"]) {
    expect(projection[secret]).toBeUndefined();
  }
  expect(Object.values(projection).every((v) => v === 1)).toBe(true);
});

it("returns no private data to an anonymous visitor", async () => {
  const res = await call({ username: "ada" });
  const body = res.json.mock.calls[0][0];
  expect(res.status).toHaveBeenCalledWith(200);
  expect(body).toMatchObject({ username: "ada", name: "Ada", postCount: 4, isFollowing: false });
  for (const secret of ["email", "passkeys", "role", "lastLogin", "providers"]) expect(body).not.toHaveProperty(secret);
  expect(body.dob).toBe("2000-03-05T00:00:00.000Z");
});

it("gives the owner their own full birthday but still no secrets", async () => {
  verifyToken.mockResolvedValue({ _id: "64b7f0c2a1b2c3d4e5f60718" });
  const res = await call({ username: "ada" }, { velo_12: "tok" });
  const body = res.json.mock.calls[0][0];
  expect(body.dob).toBe("1994-03-05T00:00:00.000Z");
  expect(body).not.toHaveProperty("email");
});

it("marks a followed profile", async () => {
  verifyToken.mockResolvedValue({ _id: "64b7f0c2a1b2c3d4e5f60999" });
  followersFindOne.mockResolvedValue({ followerId: "x" });
  const body = (await call({ username: "ada" }, { velo_12: "tok" })).json.mock.calls[0][0];
  expect(body.isFollowing).toBe(true);
});

it("rejects a non-string username and reports a missing user", async () => {
  expect((await call({ username: ["a", "b"] })).status).toHaveBeenCalledWith(400);
  findOne.mockResolvedValue(null);
  expect((await call({ username: "ghost" })).status).toHaveBeenCalledWith(404);
});
