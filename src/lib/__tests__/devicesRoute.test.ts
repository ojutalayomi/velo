/** @jest-environment node */
import handle from "@/pages/api/user/devices";

import { hashSecret } from "@/lib/accountTokens";

import { clearSessionCache, isSessionActive } from "../sessions";

import { createFakeTokens, hashedRow, legacyRow } from "./helpers/fakeTokens";

const closeUserSockets = jest.fn();
let tokens: ReturnType<typeof createFakeTokens>;
let sessionUser: string | null = "u1";

jest.mock("mongodb", () => ({
  ObjectId: class {
    constructor(public v: string) {
      if (!/^[0-9a-f]{24}$/.test(v)) throw new Error("bad id");
    }
    toString() {
      return this.v;
    }
  },
}));
jest.mock("@/lib/auth", () => ({ verifyToken: async () => (sessionUser ? { _id: sessionUser } : null) }));
const sendSecurityNotice = jest.fn();
jest.mock("@/lib/securityNotice", () => ({ sendSecurityNotice: (...a: unknown[]) => sendSecurityNotice(...a) }));
jest.mock("@/lib/socket", () => ({ closeUserSockets: (...a: unknown[]) => closeUserSockets(...a) }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { tokens: () => tokens.collection };
    }
  },
}));

const id = (n: number) => String(n).padStart(24, "0");
const withId = <T extends { _id: unknown }>(n: number, row: T): T => ({ ...row, _id: { toString: () => id(n) }, deviceInfo: {}, createdAt: "2026-01-01" });
const row = (n: number, token: string, userId: string) => withId(n, hashedRow(n, token, userId));
const oldRow = (n: number, token: string, userId: string) => withId(n, legacyRow(n, token, userId));
const CURRENT = "current-token";

function call(method: string, body?: unknown) {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() };
  const req = { method, body, cookies: { velo_12: CURRENT }, headers: { "user-agent": "jest" } };
  return handle(req as never, res as never).then(() => res);
}

beforeEach(() => {
  sessionUser = "u1";
  tokens = createFakeTokens([row(1, CURRENT, "u1"), row(2, "phone", "u1"), row(3, "laptop", "u1"), row(4, "someone-elses", "u2")]);
  closeUserSockets.mockReset().mockResolvedValue(true);
  clearSessionCache();
});

describe("GET devices", () => {
  it("marks the current device, and sends neither the token nor its hash to the browser", async () => {
    const res = await call("GET");
    const { data } = res.json.mock.calls[0][0];
    expect(data.map((d: { isCurrent: boolean }) => d.isCurrent)).toEqual([true, false, false]);
    const sent = JSON.stringify(data);
    for (const secret of [CURRENT, "phone", hashSecret(CURRENT), hashSecret("phone")]) expect(sent).not.toContain(secret);
  });

  it("does the same for rows from before hashing", async () => {
    tokens = createFakeTokens([oldRow(1, CURRENT, "u1"), oldRow(2, "phone", "u1")]);
    const { data } = (await call("GET")).json.mock.calls[0][0];
    expect(data.map((d: { isCurrent: boolean }) => d.isCurrent)).toEqual([true, false]);
    expect(JSON.stringify(data)).not.toContain("phone");
  });
});

describe("rows from before hashing", () => {
  beforeEach(() => {
    tokens = createFakeTokens([oldRow(1, CURRENT, "u1"), oldRow(2, "phone", "u1")]);
  });

  it("can be removed one by one, but not the current one", async () => {
    expect((await call("DELETE", { tokenId: id(1) })).status).toHaveBeenCalledWith(400);
    expect((await call("DELETE", { tokenId: id(2) })).status).toHaveBeenCalledWith(200);
    expect(await isSessionActive("phone", "u1")).toBe(false);
  });

  it("are ended by 'sign out of other devices', which keeps this one", async () => {
    await call("DELETE", { all: true });
    expect(tokens.rows.map((r) => r.token)).toEqual([CURRENT]);
  });
});

describe("DELETE one device", () => {
  it("ends that session at once", async () => {
    expect(await isSessionActive("phone", "u1")).toBe(true);
    const res = await call("DELETE", { tokenId: id(2) });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(await isSessionActive("phone", "u1")).toBe(false);
  });

  it("closes only that device's connections", async () => {
    await call("DELETE", { tokenId: id(2) });
    expect(closeUserSockets).toHaveBeenCalledTimes(1);
    expect(closeUserSockets).toHaveBeenCalledWith("u1", { sid: hashSecret("phone") });
  });

  it("closes nothing when the removal is refused", async () => {
    await call("DELETE", { tokenId: id(1) });
    await call("DELETE", { tokenId: id(4) });
    expect(closeUserSockets).not.toHaveBeenCalled();
  });

  it("refuses to end the current session, another user's session, or a bad id", async () => {
    expect((await call("DELETE", { tokenId: id(1) })).status).toHaveBeenCalledWith(400);
    expect((await call("DELETE", { tokenId: id(4) })).status).toHaveBeenCalledWith(404);
    expect((await call("DELETE", { tokenId: "nope" })).status).toHaveBeenCalledWith(400);
    expect(tokens.rows).toHaveLength(4);
  });

  it("refuses an id that is not a string", async () => {
    for (const tokenId of [{ $ne: "x" }, ["a"], 5, null]) {
      expect((await call("DELETE", { tokenId })).status).toHaveBeenCalledWith(400);
    }
    expect(await call("DELETE", undefined).then((r) => r.status)).toHaveBeenCalledWith(400);
    expect(tokens.rows).toHaveLength(4);
  });
});

describe("DELETE all other devices", () => {
  it("ends every other session of this user, keeps this one, and leaves other users alone", async () => {
    const res = await call("DELETE", { all: true });
    expect(sendSecurityNotice).toHaveBeenCalledWith(expect.any(String), "sessions_ended", expect.anything());
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ ended: 2 }));
    expect(tokens.rows.map((r) => r.tokenHash).sort()).toEqual([hashSecret(CURRENT), hashSecret("someone-elses")].sort());
    expect(await isSessionActive("phone", "u1")).toBe(false);
    expect(await isSessionActive(CURRENT, "u1")).toBe(true);
    expect(closeUserSockets).toHaveBeenCalledWith("u1", { exceptSid: hashSecret(CURRENT) });
  });

  it("only counts the literal true", async () => {
    for (const all of ["true", 1, {}, "yes"]) await call("DELETE", { all });
    expect(tokens.rows).toHaveLength(4);
  });

  it("needs a signed-in user", async () => {
    sessionUser = null;
    expect((await call("DELETE", { all: true })).status).toHaveBeenCalledWith(401);
    expect(tokens.rows).toHaveLength(4);
  });
});
