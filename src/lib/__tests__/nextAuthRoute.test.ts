/** @jest-environment node */
import { NextRequest } from "next/server";

import { GET, POST } from "@/app/api/auth/[...nextauth]/route";

import { createThrottleDb } from "./helpers/throttleDb";

let throttleDb = createThrottleDb();
const inner = jest.fn();

jest.mock("next-auth", () => ({ __esModule: true, default: () => (...a: unknown[]) => inner(...a) }));
jest.mock("@/lib/auth", () => ({ authOptions: {} }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { getDb: async () => throttleDb.db };
    }
  },
}));

const req = (path: string, method = "GET", ip = "8.8.8.8") =>
  new NextRequest(`https://velo.test${path}`, { method, headers: { "x-forwarded-for": ip } });

beforeEach(() => {
  process.env.VERCEL = "1";
  process.env.JWT_SECRET = "test-secret";
  throttleDb = createThrottleDb();
  inner.mockReset().mockResolvedValue(new Response("ok"));
});
afterAll(() => {
  delete process.env.VERCEL;
});

it("hands sign-in requests to NextAuth until the address has used its allowance", async () => {
  for (let i = 0; i < 30; i++) expect((await GET(req("/api/auth/callback/google"), {})).status).toBe(200);
  const res = await GET(req("/api/auth/callback/google"), {});
  expect(res.status).toBe(429);
  expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
  expect(inner).toHaveBeenCalledTimes(30);
});

it("counts sign-in and callback together, and POSTs as well", async () => {
  for (let i = 0; i < 15; i++) await GET(req("/api/auth/signin/google"), {});
  for (let i = 0; i < 15; i++) await POST(req("/api/auth/signin/google", "POST"), {});
  expect((await GET(req("/api/auth/callback/google"), {})).status).toBe(429);
});

it("never counts the session poll", async () => {
  for (let i = 0; i < 100; i++) expect((await GET(req("/api/auth/session"), {})).status).toBe(200);
});

it("counts addresses separately", async () => {
  for (let i = 0; i < 31; i++) await GET(req("/api/auth/callback/google"), {});
  expect((await GET(req("/api/auth/callback/google", "GET", "9.9.9.9"), {})).status).toBe(200);
});
