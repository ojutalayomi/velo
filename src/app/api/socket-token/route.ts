import { NextResponse } from "next/server";

import { createRateLimiter } from "@/lib/rateLimit";
import { SOCKET_TOKEN_TTL_SECONDS, signSocketToken } from "@/lib/socketTokenServer";
import { getSession } from "@/lib/auth";

const limiter = createRateLimiter(30, 60_000);

/**
 * A short-lived token proving who the signed-in user is to the socket server, which cannot read
 * the session cookie (it is HttpOnly and belongs to this site). Signed with SOCKET_AUTH_SECRET,
 * which the socket server shares.
 */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  const { userId, sid } = session;

  const limit = limiter(userId);
  if (!limit.allowed) {
    return NextResponse.json(
      { message: "Too many requests" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }

  // Tied to this session: the socket server stops accepting it once the session is signed out.
  const token = await signSocketToken(userId, SOCKET_TOKEN_TTL_SECONDS, sid);
  if (!token) {
    // Not configured: clients carry on without a token (the socket server decides if that is allowed).
    return NextResponse.json({ token: null }, { headers: { "Cache-Control": "private, no-store" } });
  }

  return NextResponse.json(
    { token, expiresIn: SOCKET_TOKEN_TTL_SECONDS },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
