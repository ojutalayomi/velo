/**
 * @jest-environment node
 */
import {
  clearedSessionCookieOptions,
  SESSION_COOKIE,
  SESSION_DAYS,
  SESSION_JWT_EXPIRY,
  SESSION_MS,
  SESSION_SECONDS,
  sessionCookieOptions,
} from "@/lib/sessionCookie";

describe("session cookie", () => {
  it("lasts 12 days, in every unit it is written in", () => {
    expect(SESSION_DAYS).toBe(12);
    expect(SESSION_SECONDS).toBe(12 * 86_400);
    expect(SESSION_MS).toBe(SESSION_SECONDS * 1000);
    expect(SESSION_JWT_EXPIRY).toBe("12d");
  });

  it("is a persistent, httpOnly, secure cookie that an installed app's launch will send (Lax, not Strict)", () => {
    expect(SESSION_COOKIE).toBe("velo_12");
    expect(sessionCookieOptions("production")).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      maxAge: SESSION_SECONDS,
      path: "/",
    });
  });

  it("only loosens to SameSite=None in development", () => {
    expect(sessionCookieOptions("development").sameSite).toBe("none");
    expect(sessionCookieOptions("test").sameSite).toBe("lax");
  });

  it("is removed with the same attributes and a zero lifetime", () => {
    expect(clearedSessionCookieOptions("production")).toEqual({
      ...sessionCookieOptions("production"),
      maxAge: 0,
    });
  });
});
