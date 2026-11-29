/** @jest-environment node */
import { jwtVerify } from "jose";

import { GET } from "@/app/api/socket-token/route";
import { hashSecret } from "@/lib/accountTokens";
import { SOCKET_TOKEN_TTL_SECONDS, signSocketToken } from "@/lib/socketTokenServer";

let session: { userId: string; sid: string } | null;
jest.mock("@/lib/auth", () => ({ getSession: async () => session }));

const SECRET = "socket-secret";
const SID = hashSecret("the-session-cookie");
const claimsOf = async (token: string) => (await jwtVerify(token, new TextEncoder().encode(SECRET), { audience: "velo-socket" })).payload;

beforeEach(() => {
  process.env.SOCKET_AUTH_SECRET = SECRET;
  session = { userId: "u1", sid: SID };
});

describe("GET /api/socket-token", () => {
  it("issues a token for the signed-in user that is tied to their session", async () => {
    const res = await GET();
    const { token, expiresIn } = await res.json();
    expect(await claimsOf(token)).toMatchObject({ sub: "u1", sid: SID });
    expect(expiresIn).toBe(SOCKET_TOKEN_TTL_SECONDS);
    expect(res.headers.get("cache-control")).toContain("no-store");
  });

  it("lives 15 minutes, not an hour", async () => {
    const { token } = await (await GET()).json();
    const { iat, exp } = await claimsOf(token);
    expect(exp! - iat!).toBe(15 * 60);
  });

  it("refuses someone who is not signed in", async () => {
    session = null;
    expect((await GET()).status).toBe(401);
  });

  it("says so, with a 503, when the socket secret is not configured (it does not hand back an empty token)", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    delete process.env.SOCKET_AUTH_SECRET;
    const res = await GET();
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.token).toBeUndefined();
    expect(body.message).toMatch(/not configured/i);
    expect(res.headers.get("cache-control")).toContain("no-store");
  });

  it("still refuses a signed-out visitor with 401 before saying anything about configuration", async () => {
    delete process.env.SOCKET_AUTH_SECRET;
    session = null;
    expect((await GET()).status).toBe(401);
  });

  it("answers 429 once one user asks more than 30 times a minute", async () => {
    session = { userId: "busy", sid: SID };
    const statuses: number[] = [];
    for (let i = 0; i < 32; i++) statuses.push((await GET()).status);
    expect(statuses.slice(0, 30).every((s) => s === 200)).toBe(true);
    expect(statuses.slice(30)).toEqual([429, 429]);
  });
});

describe("signSocketToken", () => {
  it("has no session on the short tokens a route signs for its own calls", async () => {
    const token = (await signSocketToken("u1", 120))!;
    const claims = await claimsOf(token);
    expect(claims.sub).toBe("u1");
    expect(claims.sid).toBeUndefined();
  });

  it("carries the session it is given", async () => {
    expect((await claimsOf((await signSocketToken("u1", 60, SID))!)).sid).toBe(SID);
  });
});
