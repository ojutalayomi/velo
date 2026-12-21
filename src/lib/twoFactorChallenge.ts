import { jwtVerify, SignJWT } from "jose";

/*
 * Between "password correct" and "code correct" the browser holds this short-lived signed note that
 * the password step passed. It is not a session: it only lets `/api/2fa/verify-login` ask for the
 * code. It names the account, expires in minutes, and is useless for anything else.
 */
export const CHALLENGE_TTL_SECONDS = 5 * 60;
const PURPOSE = "login-2fa";

const secretKey = () => new TextEncoder().encode(process.env.JWT_SECRET);

export async function signLoginChallenge(userId: string): Promise<string> {
  return new SignJWT({ purpose: PURPOSE })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setExpirationTime(`${CHALLENGE_TTL_SECONDS}s`)
    .sign(secretKey());
}

/** The account a valid, unexpired challenge names; null for anything else (including a session token). */
export async function readLoginChallenge(token: unknown): Promise<string | null> {
  if (typeof token !== "string" || !token || token.length > 2000) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey());
    return payload.purpose === PURPOSE && typeof payload.sub === "string" && payload.sub ? payload.sub : null;
  } catch {
    return null;
  }
}
