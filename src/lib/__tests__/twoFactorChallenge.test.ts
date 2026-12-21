/** @jest-environment node */
import { SignJWT } from "jose";

import { readLoginChallenge, signLoginChallenge } from "@/lib/twoFactorChallenge";

const key = () => new TextEncoder().encode(process.env.JWT_SECRET);

beforeEach(() => {
  process.env.JWT_SECRET = "test-secret";
});

describe("login challenge", () => {
  it("names the account it was made for", async () => {
    expect(await readLoginChallenge(await signLoginChallenge("u1"))).toBe("u1");
  });

  it("is refused when expired", async () => {
    const old = await new SignJWT({ purpose: "login-2fa" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("u1")
      .setExpirationTime(Math.floor(Date.now() / 1000) - 10)
      .sign(key());
    expect(await readLoginChallenge(old)).toBeNull();
  });

  it("is not a session, and a session is not a challenge", async () => {
    const session = await new SignJWT({ _id: "u1" }).setProtectedHeader({ alg: "HS256" }).setExpirationTime("1h").sign(key());
    expect(await readLoginChallenge(session)).toBeNull();
  });

  it("refuses one signed with another secret, and anything that is not a string", async () => {
    const token = await signLoginChallenge("u1");
    process.env.JWT_SECRET = "other";
    expect(await readLoginChallenge(token)).toBeNull();
    for (const bad of [undefined, null, 5, {}, "", "x".repeat(3000)]) expect(await readLoginChallenge(bad)).toBeNull();
  });
});
