/** @jest-environment node */
import { SignJWT } from "jose";
import { NextRequest } from "next/server";

import { GET, POST } from "@/app/api/auth/provider-consent/route";

import { createThrottleDb } from "./helpers/throttleDb";

let throttleDb = createThrottleDb();
const findOne = jest.fn();
const sendAlert = jest.fn();

jest.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "jest", "x-forwarded-for": "6.6.6.6" }) }));
jest.mock("@/lib/auth", () => ({ setCookie: jest.fn() }));
jest.mock("@/lib/signInAlert", () => ({ sendSignInAlert: (...a: unknown[]) => sendAlert(...a) }));
jest.mock("@/lib/class/User", () => ({ SocialMediaUser: class { providers = {}; constructor(public doc: Record<string, unknown>) { Object.assign(this, doc); } async setSession() {} getClientSafeData() { return {}; } } }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { users: () => ({ findOne, updateOne: jest.fn() }), getDb: async () => throttleDb.db };
    }
  },
}));

const sign = () =>
  new SignJWT({ email: "a@b.co", provider: "google", providerId: "1" })
    .setProtectedHeader({ alg: "HS256" }).setExpirationTime("1h").sign(new TextEncoder().encode("test-secret"));
const get = (token: string, ip = "4.4.4.4") =>
  new NextRequest(`https://velo.test/api/auth/provider-consent?token=${token}`, { headers: { "x-forwarded-for": ip } });
const post = (token: string, ip = "4.4.4.4") =>
  new NextRequest("https://velo.test/api/auth/provider-consent", {
    method: "POST", headers: { "x-forwarded-for": ip, "content-type": "application/json" }, body: JSON.stringify({ token }),
  });

beforeEach(() => {
  process.env.VERCEL = "1";
  process.env.JWT_SECRET = "test-secret";
  throttleDb = createThrottleDb();
  findOne.mockReset().mockResolvedValue(null);
  sendAlert.mockReset();
});
afterAll(() => {
  delete process.env.VERCEL;
});

it("stops one address after its allowance, for reads and the session-creating write together", async () => {
  const token = await sign();
  for (let i = 0; i < 15; i++) expect((await GET(get(token))).status).toBe(200);
  for (let i = 0; i < 15; i++) await POST(post(token));
  findOne.mockClear();
  for (const res of [await GET(get(token)), await POST(post(token))]) expect(res.status).toBe(429);
  expect(findOne).not.toHaveBeenCalled();
});

it("counts addresses separately", async () => {
  const token = await sign();
  for (let i = 0; i < 31; i++) await GET(get(token));
  expect((await GET(get(token, "3.3.3.3"))).status).toBe(200);
});

it("tells the owner when linking Google signs them in", async () => {
  findOne.mockResolvedValue({ _id: "u1", email: "a@b.co", firstname: "A", lastname: "B" });
  const res = await POST(post(await sign(), "6.6.6.6"));
  expect(res.status).toBe(200);
  expect(sendAlert).toHaveBeenCalledTimes(1);
  expect(sendAlert.mock.calls[0][1]).toMatchObject({ method: "google", userAgent: "jest", origin: { ip: "6.6.6.6" } });
});
