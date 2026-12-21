/** @jest-environment node */
import bcrypt from "bcrypt";

import handle from "@/pages/api/user";

const findOne = jest.fn();
const updateOne = jest.fn();
const setSession = jest.fn();
const sendEmail = jest.fn(); // the sign-in alert
const isTwoFactorEnabled = jest.fn();
let throttleDocs: Map<string, { count: number }>;

const applyDue = jest.fn();
jest.mock("@/lib/emailChange", () => ({ applyDueEmailChanges: (...a: unknown[]) => applyDue(...a) }));
jest.mock("@/lib/signInAlert", () => ({ sendSignInAlert: (...a: unknown[]) => sendEmail(...a) }));
jest.mock("@/lib/twoFactor", () => ({ isTwoFactorEnabled: (...a: unknown[]) => isTwoFactorEnabled(...a) }));
jest.mock("@/lib/twoFactorChallenge", () => ({ signLoginChallenge: async (id: string) => `challenge-for-${id}` }));
jest.mock("@/templates/PostProps", () => ({ timeFormatter: () => "t" }));
jest.mock("@/lib/suspension", () => ({
  SUSPENDED_MESSAGE: "Account suspended",
  AccountSuspendedError: class extends Error {},
}));
jest.mock("@/lib/class/User", () => ({
  SocialMediaUser: class {
    isNull: boolean;
    [key: string]: unknown;
    constructor(data: Record<string, unknown> | null) {
      this.isNull = !data;
      Object.assign(this, data ?? {});
    }
    isUserNull() {
      return this.isNull;
    }
    setSession(...args: unknown[]) {
      return setSession(...args);
    }
    getClientSafeData() {
      return { username: this.username };
    }
  },
}));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      const client = {};
      return {
        users: () => ({ findOne, updateOne }),
        getDb: async () => ({
          client,
          databaseName: "t",
          collection: () => ({
            createIndex: async () => "ok",
            findOneAndUpdate: async (filter: { _id: string; count: { $lt: number } }) => {
              const doc = throttleDocs.get(filter._id);
              if (!doc) {
                throttleDocs.set(filter._id, { count: 1 });
                return { count: 1 };
              }
              if (doc.count >= filter.count.$lt) throw Object.assign(new Error("dup"), { code: 11000 });
              doc.count += 1;
              return { ...doc };
            },
          }),
        }),
      };
    }
  },
}));

const PASSWORD = "correct horse battery";
const account = (over: Record<string, unknown> = {}) => ({
  _id: "u1",
  username: "ada",
  email: "ada@example.com",
  firstname: "Ada",
  lastname: "L",
  isEmailConfirmed: true,
  password: bcrypt.hashSync(PASSWORD, 4),
  ...over,
});

function call(body: unknown, opts: { address?: string; headers?: Record<string, string> } = {}) {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() };
  const req = {
    method: "POST",
    body,
    headers: { "user-agent": "jest", ...opts.headers },
    socket: { remoteAddress: opts.address ?? "10.0.0.1" },
  };
  return handle(req as never, res as never).then(() => res);
}
const login = (UsernameOrEmail: string, password: string, opts?: Parameters<typeof call>[1]) =>
  call({ UsernameOrEmail, password }, opts);
const outcome = (res: Awaited<ReturnType<typeof call>>) => ({
  status: res.status.mock.calls[0]?.[0] ?? 200,
  body: res.json.mock.calls[0]?.[0],
});

beforeEach(() => {
  process.env.JWT_SECRET = "test-secret";
  delete process.env.VERCEL;
  throttleDocs = new Map();
  [findOne, updateOne, setSession, sendEmail, applyDue].forEach((m) => m.mockReset());
  applyDue.mockResolvedValue(undefined);
  sendEmail.mockResolvedValue(undefined);
  isTwoFactorEnabled.mockReset();
  isTwoFactorEnabled.mockResolvedValue(false);
  findOne.mockResolvedValue(account());
});

it("applies an email change whose hold is over before looking up an email, but not for a username", async () => {
  await login("Ada@Example.com", PASSWORD);
  expect(applyDue).toHaveBeenCalledWith({ email: "Ada@Example.com" });
  applyDue.mockClear();
  await login("ada", PASSWORD);
  expect(applyDue).not.toHaveBeenCalled();
});

it("signs in with the right password", async () => {
  const res = await login("ada", PASSWORD);
  expect(outcome(res)).toEqual({ status: 200, body: { username: "ada" } });
  expect(setSession).toHaveBeenCalledTimes(1);
});

it("starts the session with where and how it began, and sends the sign-in alert", async () => {
  await login("ada", PASSWORD, { address: "10.0.0.7" });
  expect(setSession.mock.calls[0][5]).toEqual({ ip: "10.0.0.7", method: "password" });
  expect(sendEmail).toHaveBeenCalledTimes(1);
  expect(sendEmail.mock.calls[0][0]).toMatchObject({ email: "ada@example.com" });
  expect(sendEmail.mock.calls[0][1]).toMatchObject({ userAgent: "jest", origin: { ip: "10.0.0.7" } });
});

describe("an account with two-factor on", () => {
  beforeEach(() => isTwoFactorEnabled.mockResolvedValue(true));

  it("gets a challenge, not a session, once the password is right", async () => {
    const res = await login("ada", PASSWORD);
    expect(outcome(res)).toEqual({ status: 200, body: { twoFactorRequired: true, challenge: "challenge-for-u1" } });
    expect(setSession).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(updateOne).not.toHaveBeenCalled();
  });

  it("is not asked for a code when the password is wrong (and learns nothing about the account)", async () => {
    const res = await login("ada", "nope");
    expect(outcome(res)).toEqual({ status: 401, body: { error: "Invalid credentials" } });
    expect(isTwoFactorEnabled).not.toHaveBeenCalled();
  });

  it("fails the sign-in, rather than skipping the code, when the second-factor store cannot be read", async () => {
    isTwoFactorEnabled.mockRejectedValue(new Error("db down"));
    jest.spyOn(console, "error").mockImplementation(() => {});
    const res = await login("ada", PASSWORD);
    expect(outcome(res).status).toBe(500);
    expect(setSession).not.toHaveBeenCalled();
  });
});

it("never lets a JSON operator reach the database query", async () => {
  for (const UsernameOrEmail of [{ $regex: "^a" }, { $ne: null }, ["ada"]]) {
    expect(outcome(await call({ UsernameOrEmail, password: PASSWORD })).status).toBe(400);
  }
  expect(outcome(await call({ UsernameOrEmail: "ada", password: { $ne: "" } })).status).toBe(400);
  expect(findOne).not.toHaveBeenCalled();
});

it("answers a wrong password and an unknown account identically, and compares a hash both times", async () => {
  const compare = jest.spyOn(bcrypt, "compare");
  const wrong = outcome(await login("ada", "nope"));
  findOne.mockResolvedValue(null);
  const unknown = outcome(await login("ghost", "nope"));
  expect(wrong).toEqual({ status: 401, body: { error: "Invalid credentials" } });
  expect(unknown).toEqual(wrong);
  expect(compare).toHaveBeenCalledTimes(2);
  compare.mockRestore();
});

it("does not reveal an unconfirmed account to someone without the password", async () => {
  findOne.mockResolvedValue(account({ isEmailConfirmed: false }));
  expect(outcome(await login("ada", "nope")).body).toEqual({ error: "Invalid credentials" });
  expect(outcome(await login("ada", PASSWORD))).toEqual({ status: 401, body: { error: "Account not confirmed" } });
  expect(setSession).not.toHaveBeenCalled();
});

it("treats an account with no password (social or passkey sign-up) as a failed sign-in, not a crash", async () => {
  findOne.mockResolvedValue(account({ password: undefined }));
  expect(outcome(await login("ada", "anything"))).toEqual({ status: 401, body: { error: "Invalid credentials" } });
});

it("stops one address guessing one account after 8 tries", async () => {
  for (let i = 0; i < 8; i++) expect(outcome(await login("ada", `guess${i}`)).status).toBe(401);
  findOne.mockClear();
  const blocked = await login("ada", PASSWORD); // even the right password waits out the window
  expect(outcome(blocked).status).toBe(429);
  expect(blocked.setHeader).toHaveBeenCalledWith("Retry-After", expect.stringMatching(/^\d+$/));
  expect(findOne).not.toHaveBeenCalled();
});

it("does not let that block follow the account to other addresses", async () => {
  for (let i = 0; i < 9; i++) await login("ada", `guess${i}`, { address: "10.0.0.1" });
  expect(outcome(await login("ada", PASSWORD, { address: "10.0.0.2" })).status).toBe(200);
});

it("caps one address across many accounts", async () => {
  for (let i = 0; i < 30; i++) expect(outcome(await login(`user${i}`, "x", { address: "10.9.9.9" })).status).toBe(401);
  expect(outcome(await login("user99", "x", { address: "10.9.9.9" })).status).toBe(429);
});

it("cannot be dodged by forging X-Forwarded-For when the header is not trusted", async () => {
  for (let i = 0; i < 8; i++) await login("ada", "x", { headers: { "x-forwarded-for": `1.1.1.${i}` } });
  expect(outcome(await login("ada", PASSWORD, { headers: { "x-forwarded-for": "9.9.9.9" } })).status).toBe(429);
});

it("rejects other methods", async () => {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() };
  await handle({ method: "GET", body: {}, headers: {}, socket: {} } as never, res as never);
  expect(res.status).toHaveBeenCalledWith(405);
});

describe("signing in with an email address", () => {
  it("looks it up lower-cased and case-insensitively, as an email", async () => {
    await login("  Ada@Example.COM ", PASSWORD);
    expect(findOne).toHaveBeenCalledWith({ email: "ada@example.com" }, { collation: { locale: "en", strength: 2 } });
  });

  it("looks a username up as a username, exactly", async () => {
    await login("Ada_1", PASSWORD);
    expect(findOne).toHaveBeenCalledWith({ username: "Ada_1" });
  });

  it("records the login against the account, not the address", async () => {
    await login("ada@example.com", PASSWORD);
    expect(updateOne.mock.calls[0][0]).toEqual({ _id: "u1" });
  });
});
