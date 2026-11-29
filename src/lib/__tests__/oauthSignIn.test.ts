/** @jest-environment node */
import { jwtVerify } from "jose";

import { authOptions } from "@/lib/auth";
import { SocialMediaUser } from "@/lib/class/User";

import { createFakeUsers } from "./helpers/fakeUsers";

let users: ReturnType<typeof createFakeUsers>;
const setSession = jest.fn();
const storeInDB = jest.fn();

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
jest.mock("@/lib/suspension", () => ({ isUserSuspended: async () => false, AccountSuspendedError: class extends Error {} }));

const signIn = authOptions.callbacks!.signIn as (a: unknown) => Promise<string>;
const google = (email: string) => ({
  user: { email, name: "Ada Lovelace", image: "" },
  account: { provider: "google" },
  profile: { sub: "g-1" },
});

beforeEach(() => {
  process.env.JWT_SECRET = "test-secret";
  users = createFakeUsers();
  setSession.mockReset();
  storeInDB.mockReset();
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
  expect(setSession).toHaveBeenCalledTimes(1);
});

it("signs in an existing account that signed in with this provider before, whatever the case", async () => {
  users.docs.push({ _id: "u1", email: "Ada@Example.com", providers: { google: { id: "g-1" } } });
  expect(await signIn(google("ada@EXAMPLE.com"))).toBe("/home");
  expect(setSession).toHaveBeenCalledTimes(1);
  expect(storeInDB).not.toHaveBeenCalled();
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
