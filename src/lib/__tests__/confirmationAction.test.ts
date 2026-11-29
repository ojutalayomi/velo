/** @jest-environment node */
import { generateCode } from "@/app/accounts/confirm-email/failed/action";
import { hashSecret } from "@/lib/accountTokens";

import { flushAfter } from "./helpers/after";
import { createFakeUsers } from "./helpers/fakeUsers";
import { createThrottleDb } from "./helpers/throttleDb";

const confirmationEmail = jest.fn();
let users: ReturnType<typeof createFakeUsers>;
let throttleDb: ReturnType<typeof createThrottleDb>;

jest.mock("next/headers", () => ({ headers: async () => new Headers() }));
jest.mock("@/lib/email", () => ({ confirmationEmail: (...a: unknown[]) => confirmationEmail(...a) }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { users: () => users.collection, getDb: async () => throttleDb.db };
    }
  },
}));

const GENERIC = "If that address is waiting for confirmation, we have sent a new link.";
const pending = { _id: "id1", userId: "u1", email: "ada@example.com", firstname: "Ada", lastname: "L", isEmailConfirmed: false, signupNonceHash: hashSecret("x"), confirmationToken: "old" };
const done = { _id: "id2", userId: "u2", email: "done@example.com", firstname: "D", lastname: "D", isEmailConfirmed: true };

beforeEach(() => {
  process.env.JWT_SECRET = "test-secret";
  process.env.NEXT_PUBLIC_BASE_URL = "https://velo.test";
  delete process.env.VERCEL;
  throttleDb = createThrottleDb();
  users = createFakeUsers([pending, done]);
  confirmationEmail.mockReset();
});

async function ask(email: unknown) {
  const out = await generateCode({ email } as never);
  await flushAfter();
  return out;
}

it("sends a new link to an address that is waiting", async () => {
  expect(await ask("ada@example.com")).toEqual({ message: GENERIC });
  expect(confirmationEmail).toHaveBeenCalledTimes(1);
  expect(confirmationEmail.mock.calls[0][3]).toMatch(/^https:\/\/velo\.test\/accounts\/confirm-email\/.+/);
  expect(users.docs[0].confirmationToken).not.toBe("old");
});

it("drops the browser secret, so whoever opens the link has to choose a password", async () => {
  await ask("ada@example.com");
  expect(users.docs[0].signupNonceHash).toBeUndefined();
});

it("says the same thing for an unknown address and a confirmed one, and sends nothing", async () => {
  expect(await ask("nobody@example.com")).toEqual({ message: GENERIC });
  expect(await ask("done@example.com")).toEqual({ message: GENERIC });
  expect(confirmationEmail).not.toHaveBeenCalled();
});

it("sends at most 3 links an hour to one inbox, and says so", async () => {
  for (let i = 0; i < 3; i++) await ask("ada@example.com");
  confirmationEmail.mockClear();
  users.collection.findOne.mockClear();
  expect(await ask(" ADA@example.com")).toEqual({ message: "Too many requests. Please try again later." });
  expect(confirmationEmail).not.toHaveBeenCalled();
  expect(users.collection.findOne).not.toHaveBeenCalled();
});

it("does not let one inbox's limit affect another", async () => {
  for (let i = 0; i < 4; i++) await ask("ada@example.com");
  expect(await ask("done@example.com")).toEqual({ message: GENERIC });
});

it("refuses an email that is not a string without touching the database", async () => {
  for (const email of [{ $ne: null }, ["a@b.co"], 5, null, undefined, "", "a".repeat(300)]) {
    expect(await ask(email)).toEqual({ message: "Enter a valid email address" });
  }
  expect(await generateCode(undefined as never)).toEqual({ message: "Enter a valid email address" });
  expect(users.collection.findOne).not.toHaveBeenCalled();
});

it("finds a waiting account whatever case the address is written in", async () => {
  await ask("  ADA@Example.com ");
  expect(confirmationEmail).toHaveBeenCalledTimes(1);
});
