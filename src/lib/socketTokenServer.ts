import { SignJWT } from "jose";

/**
 * How long a socket token lives; clients ask for a new one before it runs out. A token is tied to
 * the session it was issued for, and the socket server checks that session when it is used, so this
 * is only the outer bound for a token whose session check could not be made.
 */
export const SOCKET_TOKEN_TTL_SECONDS = 15 * 60;

/**
 * A token proving to the socket server that `userId` is who is connecting. Only call this once
 * the user has been authenticated (a session check, or an API route acting for them). Returns
 * null when SOCKET_AUTH_SECRET is not configured.
 *
 * `sessionId` is the hash of the session cookie's token (`sessionKey`). With it, the socket server
 * only accepts the token while that session is still signed in. Leave it out for the short tokens
 * an API route signs for its own calls, which have no session of their own.
 */
export async function signSocketToken(userId: string, ttlSeconds = SOCKET_TOKEN_TTL_SECONDS, sessionId?: string) {
  const secret = process.env.SOCKET_AUTH_SECRET;
  if (!secret) return null;
  return new SignJWT(sessionId ? { sid: sessionId } : {})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setAudience("velo-socket")
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(new TextEncoder().encode(secret));
}
