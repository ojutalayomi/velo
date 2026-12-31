/** @jest-environment node */
import { SignJWT } from "jose";

import { GET } from "@/app/accounts/confirm-email/[token]/route";
import { hashSecret, newSecret } from "@/lib/accountTokens";

import { createFakeUsers } from "./helpers/fakeUsers";
import { createThrottleDb } from "./helpers/throttleDb";

const setSession = jest.fn();
const sendConfirmationEmail = jest.fn();
let cookieValue: string | undefined;
let users: ReturnType<typeof createFakeUsers>;
let throttleDb = createThrottleDb();
let forwarded = "5.5.5.5";

jest.mock("next/headers", () => ({
  headers: async () => new Headers({ "user-agent": "jest", "x-forwarded-for": forwarded }),
  cookies: async () => ({ get: (name: string) => (name === "velo_signup" && cookieValue ? { value: cookieValue } : undefined) }),
}));
jest.mock("@/lib/auth", () => ({ setCookie: jest.fn() }));
jest.mock("@/lib/email", () => ({ sendConfirmationEmail: (...a: unknown[]) => sendConfirmationEmail(...a) }));
jest.mock("@/lib/class/User", () => ({
  SocialMediaUser: class {
    async setSession(...a: unknown[]) {
      setSession(...a);
    }
  },
}));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { users: () => users.collection, getDb: async () => throttleDb.db };
    }
  },
}));

const sign = (expires = "1h") =>
  new SignJWT({ _id: "u" }).setProtectedHeader({ alg: "HS256" }).setExpirationTime(expires).sign(new TextEncoder().encode("test-secret"));

async function click(token: string) {
  const res = await GET(new Request(`https://velo.test/accounts/confirm-email/${token}`));
  return { location: res.headers.get("location") ?? "", res };
}

const BROWSER = newSecret();
let token: string;
beforeEach(async () => {
  process.env.JWT_SECRET = "test-secret";
  process.env.NEXT_PUBLIC_BASE_URL = "https://velo.test";
  process.env.VERCEL = "1"; // forwarded addresses are only believed on Vercel
  throttleDb = createThrottleDb();
  forwarded = "5.5.5.5";
  cookieValue = undefined;
  setSession.mockReset();
  sendConfirmationEmail.mockReset();
  token = await sign();
  users = createFakeUsers([
    {
      _id: "id1", email: "ada@example.com", username: "ada", firstname: "Ada", lastname: "L",
      isEmailConfirmed: false, password: "attacker-chosen-hash", confirmationToken: token, signupNonceHash: hashSecret(BROWSER),
    },
  ]);
});

it("in the browser that signed up: confirms, signs in, keeps the password", async () => {
  cookieValue = BROWSER;
  const { location } = await click(token);
  expect(location).toBe("https://velo.test/accounts/confirm-email/success");
  expect(setSession).toHaveBeenCalledTimes(1);
  expect(users.docs[0]).toMatchObject({ isEmailConfirmed: true, password: "attacker-chosen-hash" });
  expect(users.docs[0].confirmationToken).toBeUndefined();
  expect(users.docs[0].signupNonceHash).toBeUndefined();
});

describe.each([
  ["with no cookie (another device, or someone who typed in this address)", undefined],
  ["with someone else's cookie", newSecret()],
  ["with a cookie that is not even a secret", "x"],
])("opened %s", (_label, cookie) => {
  it("confirms the address but signs nobody in, and throws the sign-up password away", async () => {
    cookieValue = cookie;
    await click(token);
    expect(setSession).not.toHaveBeenCalled();
    expect(users.docs[0].isEmailConfirmed).toBe(true);
    expect(users.docs[0].password).toBeUndefined();
    expect(users.docs[0].confirmationToken).toBeUndefined();
    expect(users.docs[0].signupNonceHash).toBeUndefined();
  });

  it("sends them to choose a password, with a one-hour link that is stored only as a hash", async () => {
    cookieValue = cookie;
    const { location } = await click(token);
    const url = new URL(location);
    expect(url.pathname).toBe("/accounts/reset-password");
    expect(url.searchParams.get("welcome")).toBe("1");
    const secret = url.searchParams.get("token")!;
    expect(users.docs[0].resetToken).toBe(hashSecret(secret));
    expect(JSON.stringify(users.docs[0])).not.toContain(secret);
    const left = (users.docs[0].resetTokenExpiry as number) - Date.now();
    expect(left).toBeGreaterThan(59 * 60 * 1000);
    expect(left).toBeLessThanOrEqual(60 * 60 * 1000);
  });
});

it("treats a link from 'send me a new one' (no browser secret stored) as another browser, even with a cookie", async () => {
  delete users.docs[0].signupNonceHash;
  cookieValue = BROWSER;
  const { location } = await click(token);
  expect(new URL(location).pathname).toBe("/accounts/reset-password");
  expect(setSession).not.toHaveBeenCalled();
  expect(users.docs[0].password).toBeUndefined();
});

it("works once: the same link a second time finds nothing", async () => {
  cookieValue = BROWSER;
  await click(token);
  const again = await click(token);
  expect(again.location).toContain("/accounts/confirm-email/failed");
  expect(setSession).toHaveBeenCalledTimes(1);
});

it("refuses an expired or forged link", async () => {
  const forged = await new SignJWT({ _id: "u" }).setProtectedHeader({ alg: "HS256" }).setExpirationTime("1h").sign(new TextEncoder().encode("other"));
  for (const bad of [forged, "garbage"]) {
    expect((await click(bad)).location).toContain("/accounts/confirm-email/failed");
  }
  expect(users.docs[0].isEmailConfirmed).toBe(false);
});

describe("throttling", () => {
  afterAll(() => {
    delete process.env.VERCEL;
  });

  it("stops one address from opening links without end, before reading any account", async () => {
    for (let i = 0; i < 30; i++) await click("junk");
    const findOne = jest.spyOn(users.collection, "findOne");
    const { location } = await click(token);
    expect(location).toMatch(/confirm-email\/failed\?message=Too%20many%20attempts/);
    expect(findOne).not.toHaveBeenCalled();
    expect(users.docs[0].isEmailConfirmed).toBe(false);
  });

  it("counts addresses separately", async () => {
    for (let i = 0; i < 31; i++) await click("junk");
    forwarded = "6.6.6.6";
    cookieValue = BROWSER;
    expect((await click(token)).location).toBe("https://velo.test/accounts/confirm-email/success");
  });
});

it("points an organization to verification once it is confirmed", async () => {
  cookieValue = BROWSER;
  users.docs[0].accountType = "organization";
  expect((await click(token)).location).toBe("https://velo.test/accounts/confirm-email/success?for=organization");
});

it("points an organization there from another browser too, once it has chosen a password", async () => {
  users.docs[0].accountType = "organization";
  const { location } = await click(token);
  expect(location).toMatch(/\/accounts\/reset-password\?token=[^&]+&welcome=1&for=organization$/);
  expect(setSession).not.toHaveBeenCalled();
});
