/** @jest-environment node */
import bcrypt from "bcrypt";
import type { NextRequest } from "next/server";

import { POST } from "@/app/api/signup/route";

import { flushAfter } from "./helpers/after";
import { createFakeUsers } from "./helpers/fakeUsers";
import { createThrottleDb } from "./helpers/throttleDb";

const confirmationEmail = jest.fn();
const accountExistsEmail = jest.fn();
let throttleDb: ReturnType<typeof createThrottleDb>;
let users: ReturnType<typeof createFakeUsers>;

jest.mock("next/headers", () => ({ headers: async () => new Headers({ host: "velo.test" }) }));
let mockUuid = 0;
jest.mock("uuid", () => ({ v4: () => `uuid-${++mockUuid}` }));
jest.mock("@/lib/email", () => ({
  confirmationEmail: (...a: unknown[]) => confirmationEmail(...a),
  accountExistsEmail: (...a: unknown[]) => accountExistsEmail(...a),
}));
jest.mock("@/lib/class/User", () => ({
  SocialMediaUser: class {
    _id: unknown;
    constructor(data: { _id: unknown }) {
      Object.assign(this, data);
    }
    async storeInDB() {
      users.docs.push({ ...(this as object) } as never);
    }
    async createPersonalChatForUser() {}
  },
}));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return {
        users: () => users.collection,
        getDb: async () => throttleDb.db,
        chatParticipants: () => ({ find: () => ({ toArray: async () => [] }) }),
      };
    }
  },
}));

const flush = flushAfter;
const PASSWORD = "Str0ng!Passw0rd#2026";
const PICTURE = "https://profile-display-images.s3.eu-north-1.amazonaws.com/2026/ada-1.png";
const body = (over: Record<string, unknown> = {}) => ({
  firstname: "Ada", lastname: "L", email: "ada@example.com", username: "ada", password: PASSWORD, ...over,
});
async function call(payload: unknown, headers: Record<string, string> = {}) {
  const req = new Request("http://velo.test/api/signup", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof payload === "string" ? payload : JSON.stringify(payload),
  });
  const res = await POST(req as unknown as NextRequest);
  return { status: res.status, body: await res.json(), res, cookie: res.cookies.get("velo_signup")?.value };
}

let hash: jest.SpyInstance;
beforeEach(() => {
  process.env.JWT_SECRET = "test-secret";
  process.env.NEXT_PUBLIC_BASE_URL = "https://velo.test";
  delete process.env.VERCEL;
  throttleDb = createThrottleDb();
  users = createFakeUsers();
  [confirmationEmail, accountExistsEmail].forEach((m) => m.mockReset());
  hash = jest.spyOn(bcrypt, "hash").mockImplementation((async () => "hashed") as never);
});
afterEach(() => hash.mockRestore());

describe("a new sign-up", () => {
  it("creates an unconfirmed account and sends one confirmation email", async () => {
    const out = await call(body());
    await flush();
    expect(out).toMatchObject({ status: 200, body: { requiresEmailConfirmation: true, email: "ada@example.com" } });
    expect(users.docs).toHaveLength(1);
    expect(users.docs[0]).toMatchObject({ email: "ada@example.com", username: "ada", isEmailConfirmed: false, password: "hashed" });
    expect(confirmationEmail).toHaveBeenCalledTimes(1);
    expect(confirmationEmail.mock.calls[0][3]).toMatch(/^https:\/\/velo\.test\/accounts\/confirm-email\/.+/);
  });

  it("stores a person as a person", async () => {
    await call(body());
    expect(users.docs[0]).toMatchObject({ accountType: "human", name: "Ada L", verified: false });
  });

  it("stores an organization under one name, with no badge, and mentions verification in the email", async () => {
    await call(body({ accountType: "organization", firstname: "Acme Foods", lastname: "" }));
    await flush();
    expect(users.docs[0]).toMatchObject({
      accountType: "organization", name: "Acme Foods", firstname: "Acme Foods", lastname: "", verified: false,
    });
    expect(confirmationEmail.mock.calls[0][4]).toBe(true);
  });

  it("lets a retry change the kind of account", async () => {
    await call(body());
    await call(body({ accountType: "organization", firstname: "Acme Foods", lastname: "" }));
    expect(users.docs).toHaveLength(1);
    expect(users.docs[0]).toMatchObject({ accountType: "organization", name: "Acme Foods" });
  });

  it("refuses an account type nobody may choose", async () => {
    expect((await call(body({ accountType: "bot" }))).status).toBe(400);
    expect(users.docs).toHaveLength(0);
  });

  it("ties the link to this browser: a secret cookie, and only its hash is stored", async () => {
    const out = await call(body());
    expect(out.cookie).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const { hashSecret } = await import("@/lib/accountTokens");
    expect(users.docs[0].signupNonceHash).toBe(hashSecret(out.cookie!));
    expect(JSON.stringify(users.docs[0])).not.toContain(out.cookie!);
    const header = out.res.headers.get("set-cookie") ?? "";
    expect(header).toMatch(/HttpOnly/i);
    expect(header).toMatch(/SameSite=lax/i);
    expect(header).toMatch(/Path=\/accounts\/confirm-email/);
  });

  it("is never barred, however many times the same unconfirmed address has tried", async () => {
    await call(body());
    users.docs[0].signUpCount = 9;
    const again = await call(body({ password: "An0ther!Passw0rd#2026" }));
    expect(again.status).toBe(200);
  });

  it("lets a retry replace an unconfirmed sign-up: new password, new link, new browser secret", async () => {
    const first = await call(body());
    const before = { ...users.docs[0] };
    hash.mockImplementation((async () => "hashed-2") as never);
    const second = await call(body({ password: "An0ther!Passw0rd#2026" }));
    await flush();
    expect(second.status).toBe(200);
    expect(users.docs).toHaveLength(1);
    expect(users.docs[0].password).toBe("hashed-2");
    expect(users.docs[0].confirmationToken).not.toBe(before.confirmationToken);
    expect(users.docs[0].signupNonceHash).not.toBe(before.signupNonceHash);
    expect(second.cookie).not.toBe(first.cookie);
  });
});

describe("an address that already has an account", () => {
  const existing = {
    _id: "id1", email: "ada@example.com", username: "ada", firstname: "Ada", lastname: "L",
    isEmailConfirmed: true, password: "their-hash",
  };

  it("gets the same answer as a new sign-up, and the owner is told by email instead", async () => {
    const fresh = await call(body({ email: "new@example.com", username: "newbie" }));
    await flush();
    users = createFakeUsers([existing]);
    confirmationEmail.mockReset();
    const taken = await call(body({ username: "someone_else" }));
    await flush();

    expect(taken.status).toBe(fresh.status);
    expect(Object.keys(taken.body).sort()).toEqual(Object.keys(fresh.body).sort());
    expect(taken.body.message).toBe(fresh.body.message);
    expect(taken.cookie).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(confirmationEmail).not.toHaveBeenCalled();
    expect(accountExistsEmail).toHaveBeenCalledTimes(1);
    expect(accountExistsEmail.mock.calls[0][0]).toBe("ada@example.com");
  });

  it("changes nothing on the existing account", async () => {
    users = createFakeUsers([existing]);
    await call(body({ username: "ada", password: "An0ther!Passw0rd#2026" }));
    await flush();
    expect(users.docs).toHaveLength(1);
    expect(users.docs[0]).toMatchObject({ password: "their-hash", isEmailConfirmed: true });
    expect(users.docs[0].confirmationToken).toBeUndefined();
    expect(users.docs[0].signupNonceHash).toBeUndefined();
  });

  it("only ever says a username is taken (usernames are public), never that the email is", async () => {
    users = createFakeUsers([existing, { _id: "id2", email: "grace@example.com", username: "grace", isEmailConfirmed: true }]);
    const out = await call(body({ username: "grace" }));
    expect(out.status).toBe(409);
    expect(JSON.stringify(out.body)).not.toMatch(/email/i);
  });
});

describe("what a username and a picture may be", () => {
  it.each(["ab", "has space", "a".repeat(21), "bad-char!", "status", "Admin", "API", "login", "velo"])(
    "refuses the username %j",
    async (username) => {
      expect((await call(body({ username }))).status).toBe(400);
      expect(users.docs).toHaveLength(0);
    }
  );

  it("accepts an ordinary one", async () => {
    expect((await call(body({ username: "Ada_99" }))).status).toBe(200);
  });

  it.each([
    "http://profile-display-images.s3.amazonaws.com/a.png",
    "https://evil.example.com/a.png",
    "https://evil.com/profile-display-images.s3.amazonaws.com/a.png",
    "https://profile-display-images.s3.amazonaws.com.evil.com/a.png",
    "https://post-s.s3.amazonaws.com/a.png",
    "https://profile-display-images.s3.amazonaws.com/a.png?x=1",
    "https://user:pw@profile-display-images.s3.amazonaws.com/a.png",
    "https://profile-display-images.s3.amazonaws.com/../secret.png",
    "https://profile-display-images.s3.amazonaws.com/%2e%2e/secret.png",
    "javascript:alert(1)",
    "data:image/png;base64,AAAA",
  ])("refuses the picture %s", async (displayPicture) => {
    expect((await call(body({ displayPicture }))).status).toBe(400);
    expect(users.docs).toHaveLength(0);
  });

  it("accepts no picture, and one from our own bucket", async () => {
    expect((await call(body({ displayPicture: "" }))).status).toBe(200);
    users = createFakeUsers();
    expect((await call(body({ displayPicture: PICTURE }))).status).toBe(200);
    expect(users.docs[0].displayPicture).toBe(PICTURE);
  });
});

describe("limits", () => {
  it("stops sending to one inbox after 3 sign-ups an hour, before hashing or emailing", async () => {
    for (let i = 0; i < 3; i++) expect((await call(body())).status).toBe(200);
    await flush();
    hash.mockClear();
    confirmationEmail.mockClear();
    const blocked = await call(body());
    await flush();
    expect(blocked.status).toBe(429);
    expect(blocked.res.headers.get("retry-after")).toMatch(/^\d+$/);
    expect(hash).not.toHaveBeenCalled();
    expect(confirmationEmail).not.toHaveBeenCalled();
  });

  it("counts an inbox the same however it is written", async () => {
    for (const email of ["ada@example.com", "ADA@example.com", "Ada@Example.com"]) await call(body({ email }));
    expect((await call(body({ email: "ADA@EXAMPLE.COM" }))).status).toBe(429);
  });

  it("does not let one inbox's limit affect another", async () => {
    for (let i = 0; i < 4; i++) await call(body());
    expect((await call(body({ email: "grace@example.com", username: "grace" }))).status).toBe(200);
  });

  it("caps one address at 20 sign-ups an hour when the address can be trusted", async () => {
    process.env.VERCEL = "1";
    const statuses: number[] = [];
    for (let i = 0; i < 22; i++) {
      statuses.push((await call(body({ email: `user${i}@example.com`, username: `user${i}` }), { "x-forwarded-for": "203.0.113.9" })).status);
    }
    expect(statuses.slice(0, 20)).toEqual(Array(20).fill(200));
    expect(statuses.slice(20)).toEqual([429, 429]);
    expect((await call(body({ email: "other@example.com", username: "other" }), { "x-forwarded-for": "203.0.113.10" })).status).toBe(200);
  });

  it("does not pool everyone into one bucket when no address is available", async () => {
    for (let i = 0; i < 25; i++) {
      expect((await call(body({ email: `user${i}@example.com`, username: `user${i}` }), { "x-forwarded-for": "6.6.6.6" })).status).toBe(200);
    }
  });
});

describe("what the body must be", () => {
  it("refuses non-string fields before any database lookup", async () => {
    for (const payload of [
      body({ username: { $ne: null } }),
      body({ email: { $ne: null } }),
      body({ password: { $ne: "" } }),
      body({ firstname: ["a"] }),
      "{not json",
      "null",
    ]) {
      expect((await call(payload)).status).toBe(400);
    }
    expect(users.collection.findOne).not.toHaveBeenCalled();
    expect(hash).not.toHaveBeenCalled();
    expect(confirmationEmail).not.toHaveBeenCalled();
  });

  it("still rejects a bad email address and a weak password", async () => {
    expect((await call(body({ email: "not-an-email" }))).status).toBe(400);
    expect((await call(body({ password: "short" }))).status).toBe(400);
  });
});

describe("the spelling of an address", () => {
  it("stores and returns it lower-cased and trimmed", async () => {
    const out = await call(body({ email: "  Ada@Example.COM " }));
    expect(out.body.email).toBe("ada@example.com");
    expect(users.docs[0].email).toBe("ada@example.com");
  });

  it("sees an account that was stored in another case, so it never makes a second one", async () => {
    users.docs.push({ _id: "old", email: "Ada@Example.com", username: "ada", firstname: "A", lastname: "L", isEmailConfirmed: true });
    const out = await call(body({ email: "ADA@example.com" }));
    await flush();
    expect(out.status).toBe(200);
    expect(users.docs).toHaveLength(1);
    expect(accountExistsEmail).toHaveBeenCalledTimes(1);
  });

  it("does not call the username taken when it belongs to this address in another case", async () => {
    users.docs.push({ _id: "old", email: "Ada@Example.com", username: "ada", firstname: "A", lastname: "L", isEmailConfirmed: false });
    expect((await call(body({ email: "ada@example.com" }))).status).toBe(200);
  });
});

describe("a username held by a sign-up nobody confirmed", () => {
  const holder = (over: Record<string, unknown> = {}) => ({
    _id: "squatter", email: "squatter@example.com", username: "ada", firstname: "S", lastname: "Q",
    isEmailConfirmed: false, time: new Date().toISOString(), ...over,
  });
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

  it("stays taken for the first day", async () => {
    users.docs.push(holder({ time: hoursAgo(23) }));
    expect((await call(body())).status).toBe(409);
    expect(users.docs).toHaveLength(1);
  });

  it("is released after a day: the old sign-up is removed and the new one gets the name", async () => {
    users.docs.push(holder({ time: hoursAgo(25) }));
    const out = await call(body());
    expect(out.status).toBe(200);
    expect(users.docs.map((d) => d.email)).toEqual(["ada@example.com"]);
  });

  it("is never taken from a confirmed account, however old", async () => {
    users.docs.push(holder({ isEmailConfirmed: true, time: hoursAgo(9999) }));
    expect((await call(body())).status).toBe(409);
    expect(users.docs).toHaveLength(1);
  });

  it("cannot be got round by changing the case of the name", async () => {
    users.docs.push(holder({ username: "Ada", isEmailConfirmed: true }));
    expect((await call(body({ username: "ada" }))).status).toBe(409);
  });
});
