/** @jest-environment node */
import { generateCode } from "@/app/accounts/confirm-email/failed/action";
import { createThrottleDb } from "./helpers/throttleDb";

const findOne = jest.fn();
const confirmationEmail = jest.fn();
let throttleDb: ReturnType<typeof createThrottleDb>;

jest.mock("next/headers", () => ({ headers: async () => new Headers() }));
jest.mock("@/lib/email", () => ({ confirmationEmail: (...a: unknown[]) => confirmationEmail(...a) }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { users: () => ({ findOne, updateOne: jest.fn() }), getDb: async () => throttleDb.db };
    }
  },
}));

beforeEach(() => {
  process.env.JWT_SECRET = "test-secret";
  process.env.NEXT_PUBLIC_BASE_URL = "https://velo.test";
  delete process.env.VERCEL;
  throttleDb = createThrottleDb();
  [findOne, confirmationEmail].forEach((m) => m.mockReset());
  findOne.mockResolvedValue({ userId: "u1", firstname: "Ada", lastname: "L", isEmailConfirmed: false });
});

it("sends the link", async () => {
  expect(await generateCode({ email: "ada@example.com" })).toEqual({ message: "Confirmation link sent" });
  expect(confirmationEmail).toHaveBeenCalledTimes(1);
});

it("sends at most 3 links an hour to one inbox, and says so", async () => {
  for (let i = 0; i < 3; i++) await generateCode({ email: "ada@example.com" });
  confirmationEmail.mockClear();
  findOne.mockClear();
  expect(await generateCode({ email: " ADA@example.com" })).toEqual({ message: "Too many requests. Please try again later." });
  expect(confirmationEmail).not.toHaveBeenCalled();
  expect(findOne).not.toHaveBeenCalled();
});

it("does not let one inbox's limit affect another", async () => {
  for (let i = 0; i < 4; i++) await generateCode({ email: "ada@example.com" });
  expect(await generateCode({ email: "grace@example.com" })).toEqual({ message: "Confirmation link sent" });
});

it("refuses an email that is not a string without touching the database", async () => {
  for (const email of [{ $ne: null }, ["a@b.co"], 5, null, undefined, "", "a".repeat(300)]) {
    expect(await generateCode({ email } as never)).toEqual({ message: "Enter a valid email address" });
  }
  expect(await generateCode(undefined as never)).toEqual({ message: "Enter a valid email address" });
  expect(findOne).not.toHaveBeenCalled();
});
