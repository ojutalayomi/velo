/** @jest-environment node */
import { POST } from "@/app/api/logout/route";

import { clearSessionCache, isSessionActive } from "../sessions";

import { createFakeTokens, hashedRow, legacyRow } from "./helpers/fakeTokens";

let tokens: ReturnType<typeof createFakeTokens>;
let cookie: string | undefined;

jest.mock("next/headers", () => ({ cookies: async () => ({ get: () => (cookie ? { value: cookie } : undefined) }) }));
jest.mock("@/lib/socket", () => ({ closeUserSockets: jest.fn() }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { tokens: () => tokens.collection };
    }
  },
}));

beforeEach(() => {
  cookie = "mine";
  tokens = createFakeTokens([hashedRow(1, "mine", "u1"), hashedRow(2, "other", "u1")]);
  clearSessionCache();
});

it("ends this session straight away, not after the memory window", async () => {
  expect(await isSessionActive("mine", "u1")).toBe(true);
  const res = await POST({} as never);
  expect(res.status).toBe(200);
  expect(await isSessionActive("mine", "u1")).toBe(false);
});

it("leaves the user's other devices signed in", async () => {
  await POST({} as never);
  expect(await isSessionActive("other", "u1")).toBe(true);
});

it("answers 400 without a cookie", async () => {
  cookie = undefined;
  expect((await POST({} as never)).status).toBe(400);
});

it("also signs out a session stored before hashing", async () => {
  tokens = createFakeTokens([legacyRow(1, "mine", "u1"), legacyRow(2, "other", "u1")]);
  await POST({} as never);
  expect(tokens.rows.map((r) => r.token)).toEqual(["other"]);
  expect(await isSessionActive("mine", "u1")).toBe(false);
});
