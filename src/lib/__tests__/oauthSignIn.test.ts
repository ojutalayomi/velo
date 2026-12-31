/** @jest-environment node */
import { jwtVerify } from "jose";

import { authOptions } from "@/lib/auth";
import { SocialMediaUser } from "@/lib/class/User";

import { createFakeUsers } from "./helpers/fakeUsers";

let users: ReturnType<typeof createFakeUsers>;
const setSession = jest.fn();
const storeInDB = jest.fn();
const sendAlert = jest.fn();

jest.mock("next/headers", () => ({
  headers: async () => new Headers({ "user-agent": "jest", referer: "https://velo.test/accounts/login?backTo=%2Fhome" }),
  cookies: async () => ({ get: () => undefined }),
}));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { users: () => users.collection };
    }
  },
}));
jest.mock("@/lib/signInAlert", () => ({ sendSignInAlert: (...a: unknown[]) => sendAlert(...a) }));
jest.mock("@/lib/suspension", () => ({ isUserSuspended: async () => false, AccountSuspendedError: class extends Error {} }));

const signIn = authOptions.callbacks!.signIn as (a: unknown) => Promise<string>;
const google = (email: string) => ({
  user: { email, name: "Ada Lovelace", image: "" },
  account: { provider: "google" },
  profile: { sub: "g-1", email_verified: true },
});

beforeEach(() => {
  process.env.JWT_SECRET = "test-secret";
  users = createFakeUsers();
  setSession.mockReset();
  storeInDB.mockReset();
  sendAlert.mockReset();
  jest.spyOn(SocialMediaUser.prototype, "setSession").mockImplementation(setSession);
  jest.spyOn(SocialMediaUser.prototype, "storeInDB").mockImplementation(storeInDB);
  jest.spyOn(SocialMediaUser.prototype, "createPersonalChatForUser").mockResolvedValue(undefined as never);
});
afterEach(() => jest.restoreAllMocks());

it("creates the account for someone it has never seen, with the address lower-cased", async () => {
  const to = await signIn(google("Ada@Example.COM"));
  expect(to).toMatch(/^\/accounts\/signup-complete\?email=ada%40example\.com/);
  expect(storeInDB).toHaveBeenCalledTimes(1);
  expect((storeInDB.mock.contexts[0] as { email: string }).email).toBe("ada@example.com");
  // Signing up with Google is not verification: the badge needs an approved application.
  expect((storeInDB.mock.contexts[0] as { verified: boolean }).verified).toBe(false);
  expect(setSession).toHaveBeenCalledTimes(1);
});

it("signs in an existing account that signed in with this provider before, whatever the case", async () => {
  users.docs.push({ _id: "u1", email: "Ada@Example.com", providers: { google: { id: "g-1" } } });
  expect(await signIn(google("ada@EXAMPLE.com"))).toBe("/home");
  expect(setSession).toHaveBeenCalledTimes(1);
  expect(storeInDB).not.toHaveBeenCalled();
  // The owner is told, with the way it was done.
  expect(sendAlert).toHaveBeenCalledTimes(1);
  expect(sendAlert.mock.calls[0][1]).toMatchObject({ method: "google", userAgent: "jest" });
});

it("does not send a sign-in alert for an account that was just created", async () => {
  await signIn(google("new@example.com"));
  expect(sendAlert).not.toHaveBeenCalled();
});

it("sends an existing account that never used this provider to the consent page, never making a duplicate", async () => {
  users.docs.push({ _id: "u1", email: "ada@example.com" });
  const to = await signIn(google("ADA@example.com"));
  expect(to).toMatch(/^\/auth\/provider-consent\?token=/);
  expect(storeInDB).not.toHaveBeenCalled();
  expect(setSession).not.toHaveBeenCalled();
  const token = decodeURIComponent(to.split("token=")[1]);
  const { payload } = await jwtVerify(token, new TextEncoder().encode("test-secret"));
  expect(payload.email).toBe("ada@example.com");
});

describe("a profile the provider did not verify", () => {
  const refused = async (input: unknown) => {
    jest.spyOn(console, "warn").mockImplementation(() => {});
    users.docs.push({ _id: "u1", email: "ada@example.com", providers: { google: { id: "g-1" } } });
    expect(await signIn(input)).toBe(false);
    expect(setSession).not.toHaveBeenCalled();
    expect(storeInDB).not.toHaveBeenCalled();
    expect(users.collection.findOne).not.toHaveBeenCalled();
  };
  const base = google("ada@example.com");

  it.each([
    ["email_verified is false", { ...base, profile: { sub: "g-1", email_verified: false } }],
    ["email_verified is missing", { ...base, profile: { sub: "g-1" } }],
    ["email_verified is a string", { ...base, profile: { sub: "g-1", email_verified: "true" } }],
    ["there is no profile", { ...base, profile: undefined }],
    ["there is no email", { ...base, user: { name: "A" } }],
    ["the provider is not supported", { ...base, account: { provider: "facebook" } }],
    ["there is no account", { ...base, account: null }],
  ])("refuses sign-in when %s, without touching any account", async (_label, input) => refused(input));
});
