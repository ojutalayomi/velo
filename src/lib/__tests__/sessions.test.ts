/** @jest-environment node */

import { verifyToken, verifyTokenIgnoringSuspension } from "../auth";
import { clearSessionCache, forgetSession, isSessionActive, revokeUserSessions, SESSION_CACHE_MS } from "../sessions";
import { clearSuspensionCache } from "../suspension";

import { createFakeTokens } from "./helpers/fakeTokens";

const closeUserSockets = jest.fn();
let tokens: ReturnType<typeof createFakeTokens>;

jest.mock("jose", () => ({
  SignJWT: class {},
  jwtVerify: async (token: string) => {
    if (!token.startsWith("valid:")) throw new Error("bad token");
    return { payload: token === "valid:" ? {} : { _id: token.slice(6).split("#")[0] } };
  },
}));
jest.mock("bson", () => ({ ObjectId: class {} }));
jest.mock("next/headers", () => ({ cookies: jest.fn(), headers: jest.fn() }));
jest.mock("next-auth/providers/google", () => jest.fn());
jest.mock("next-auth/providers/facebook", () => jest.fn());
jest.mock("uuid", () => ({ v4: () => "id" }));
jest.mock("../class/User", () => ({ SocialMediaUser: class {}, UserSchema: class {} }));
jest.mock("mongodb", () => ({ ObjectId: class { static isValid() { return true; } } }));
jest.mock("@/lib/socket", () => ({ closeUserSockets: (...a: unknown[]) => closeUserSockets(...a) }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { users: () => ({ findOne: async () => ({ suspended: false }) }), tokens: () => tokens.collection };
    }
  },
}));

// "valid:<user>#<device>" is a correctly signed token; the part after # only tells devices apart.
const A1 = "valid:aaaaaaaaaaaaaaaaaaaaaaaa#1";
const A2 = "valid:aaaaaaaaaaaaaaaaaaaaaaaa#2";
const B1 = "valid:bbbbbbbbbbbbbbbbbbbbbbbb#1";
const UA = "aaaaaaaaaaaaaaaaaaaaaaaa";
const UB = "bbbbbbbbbbbbbbbbbbbbbbbb";
const row = (token: string, userId: string, n: number) => ({ _id: { toString: () => `t${n}` }, token, userId });

beforeEach(() => {
  process.env.JWT_SECRET = "test-secret";
  tokens = createFakeTokens([row(A1, UA, 1), row(A2, UA, 2), row(B1, UB, 3)]);
  closeUserSockets.mockReset().mockResolvedValue(true);
  clearSessionCache();
  clearSuspensionCache();
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe("verifyToken", () => {
  it("accepts a signed token whose session row exists", async () => {
    expect(await verifyToken(A1)).toMatchObject({ _id: UA });
  });

  it("refuses a correctly signed token with no session row (signed out, removed, reset)", async () => {
    tokens.rows.splice(0, 1);
    expect(await verifyToken(A1)).toBeNull();
    expect(await verifyTokenIgnoringSuspension(A1)).toBeNull();
  });

  it("does not accept another user's row for this token", async () => {
    tokens.rows[0].userId = UB;
    expect(await verifyToken(A1)).toBeNull();
  });

  it("refuses a token with no user id in it, and one that is not signed", async () => {
    expect(await verifyToken("valid:")).toBeNull();
    expect(await verifyToken("forged")).toBeNull();
  });

  it("keeps working when the database cannot be reached (an outage signs nobody out)", async () => {
    tokens.collection.findOne.mockRejectedValueOnce(new Error("db down"));
    expect(await verifyToken(A1)).toMatchObject({ _id: UA });
  });
});

describe("the short memory", () => {
  it("asks the database once for a burst of requests", async () => {
    for (let i = 0; i < 5; i++) expect(await isSessionActive(A1, UA)).toBe(true);
    expect(tokens.collection.findOne).toHaveBeenCalledTimes(1);
  });

  it("notices a revoked session once the window passes, even on an instance that did not revoke it", async () => {
    const now = Date.now();
    const spy = jest.spyOn(Date, "now").mockReturnValue(now);
    expect(await isSessionActive(A1, UA)).toBe(true);
    tokens.rows.splice(0, 1); // another instance deleted the row
    expect(await isSessionActive(A1, UA)).toBe(true); // still remembered
    spy.mockReturnValue(now + SESSION_CACHE_MS + 1);
    expect(await isSessionActive(A1, UA)).toBe(false);
  });

  it("is forgotten at once on the instance that ends the session", async () => {
    expect(await isSessionActive(A1, UA)).toBe(true);
    tokens.rows.splice(0, 1);
    forgetSession(A1);
    expect(await isSessionActive(A1, UA)).toBe(false);
  });

  it("never lets one user's remembered session vouch for another user's", async () => {
    expect(await isSessionActive(A1, UA)).toBe(true);
    expect(await isSessionActive(A1, UB)).toBe(false);
  });
});

describe("revokeUserSessions", () => {
  it("ends every session of that user and no one else's, immediately", async () => {
    expect(await verifyToken(A1)).not.toBeNull();
    expect(await verifyToken(A2)).not.toBeNull();
    expect(await revokeUserSessions(UA)).toBe(2);
    expect(await verifyToken(A1)).toBeNull();
    expect(await verifyToken(A2)).toBeNull();
    expect(await verifyToken(B1)).not.toBeNull();
    expect(tokens.rows).toHaveLength(1);
  });

  it("closes the user's live sockets", async () => {
    await revokeUserSessions(UA);
    expect(closeUserSockets).toHaveBeenCalledWith(UA);
  });

  it("can keep the device that asked", async () => {
    await verifyToken(A1);
    expect(await revokeUserSessions(UA, { exceptToken: A1 })).toBe(1);
    expect(await verifyToken(A1)).not.toBeNull();
    expect(await verifyToken(A2)).toBeNull();
    expect(tokens.rows.map((r) => r.token).sort()).toEqual([A1, B1].sort());
  });
});
