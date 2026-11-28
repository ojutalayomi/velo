/** @jest-environment node */
import type { NextRequest } from "next/server";

import { POST as optionsPOST } from "@/app/api/passkey/authenticate/options/route";
import { POST as verifyPOST } from "@/app/api/passkey/authenticate/verify/route";
import { createThrottleDb } from "./helpers/throttleDb";

const findOne = jest.fn();
const insertChallenge = jest.fn();
let throttleDb: ReturnType<typeof createThrottleDb>;

jest.mock("next/headers", () => ({ headers: async () => new Headers() }));
jest.mock("@/lib/auth", () => ({ setCookie: jest.fn() }));
jest.mock("@/lib/suspension", () => ({ SUSPENDED_MESSAGE: "Account suspended", AccountSuspendedError: class extends Error {} }));
jest.mock("@/lib/class/User", () => ({
  SocialMediaUser: class {
    passkeys: unknown[];
    constructor(data: { passkeys?: unknown[] }) {
      this.passkeys = data.passkeys ?? [];
    }
  },
}));
jest.mock("@/lib/webauthn", () => ({
  generatePasskeyAuthenticationOptions: async ({ credentials }: { credentials: unknown[] }) => ({ challenge: "c1", allowCredentials: credentials }),
  verifyPasskeyAuthentication: jest.fn(),
}));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { users: () => ({ findOne }), getDb: async () => throttleDb.db };
    }
  },
}));

function post(handler: (r: NextRequest) => Promise<Response>, payload: unknown, headers: Record<string, string> = {}) {
  const req = new Request("http://velo.test/api/passkey", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof payload === "string" ? payload : JSON.stringify(payload),
  });
  return handler(req as unknown as NextRequest).then(async (res) => ({ status: res.status, body: await res.json(), res }));
}
const ip = { "x-forwarded-for": "203.0.113.9" };

beforeEach(() => {
  process.env.JWT_SECRET = "test-secret";
  process.env.VERCEL = "1";
  throttleDb = createThrottleDb({
    passkey_challenges: { createIndex: async () => "ok", insertOne: insertChallenge },
  });
  findOne.mockReset();
  insertChallenge.mockReset();
  findOne.mockResolvedValue(null);
});
afterAll(() => {
  delete process.env.VERCEL;
});

describe("authenticate/options", () => {
  it("returns options and stores one challenge", async () => {
    expect((await post(optionsPOST, { username: "ada" }, ip)).status).toBe(200);
    expect(insertChallenge).toHaveBeenCalledTimes(1);
  });

  it("works without a username (a discoverable passkey)", async () => {
    expect((await post(optionsPOST, {}, ip)).status).toBe(200);
    expect((await post(optionsPOST, { username: "" }, ip)).status).toBe(200);
  });

  it("never lets a query operator pick someone else's credentials", async () => {
    findOne.mockResolvedValue({ passkeys: [{ id: "victim-credential" }] });
    for (const username of [{ $ne: null }, { $regex: "^a" }, ["ada"], 5]) {
      const out = await post(optionsPOST, { username }, ip);
      expect(out.status).toBe(400);
      expect(JSON.stringify(out.body)).not.toContain("victim-credential");
    }
    expect(findOne).not.toHaveBeenCalled();
    expect((await post(optionsPOST, "{not json", ip)).status).toBe(200); // no username at all
  });

  it("stops one address after 30 calls in 10 minutes, without storing more challenges", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 32; i++) statuses.push((await post(optionsPOST, {}, ip)).status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(30);
    expect(statuses.slice(30)).toEqual([429, 429]);
    expect(insertChallenge).toHaveBeenCalledTimes(30);
    expect((await post(optionsPOST, {}, { "x-forwarded-for": "203.0.113.77" })).status).toBe(200);
  });
});

describe("authenticate/verify", () => {
  const response = (id: unknown) => ({ response: { id, response: { clientDataJSON: "x" } } });

  it("refuses an id that is not a plain string before any lookup", async () => {
    for (const id of [{ $ne: null }, ["a"], 5, "", null]) {
      expect((await post(verifyPOST, response(id), ip)).status).toBe(400);
    }
    expect((await post(verifyPOST, "{not json", ip)).status).toBe(400);
    expect((await post(verifyPOST, {}, ip)).status).toBe(400);
    expect(findOne).not.toHaveBeenCalled();
  });

  it("answers 404 for an unknown credential", async () => {
    expect((await post(verifyPOST, response("nope"), ip)).status).toBe(404);
  });

  it("stops one address after 30 attempts in 10 minutes, before touching users", async () => {
    for (let i = 0; i < 30; i++) await post(verifyPOST, response("nope"), ip);
    findOne.mockClear();
    const blocked = await post(verifyPOST, response("nope"), ip);
    expect(blocked.status).toBe(429);
    expect(blocked.res.headers.get("retry-after")).toMatch(/^\d+$/);
    expect(findOne).not.toHaveBeenCalled();
  });

  it("does not spend the options allowance", async () => {
    for (let i = 0; i < 30; i++) await post(optionsPOST, {}, ip);
    expect((await post(verifyPOST, response("nope"), ip)).status).toBe(404);
  });
});
