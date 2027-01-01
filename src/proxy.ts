import { jwtVerify } from "jose";
import { NextRequest, NextResponse } from "next/server";

import { apiThrottleRules, isThrottledApiPath } from "@/lib/apiThrottle";
import { prefersWelcome } from "@/lib/accountLinks";
import { clientAddress } from "@/lib/authThrottle";
import { getRedis } from "@/lib/redis";
import { clearedSessionCookieOptions } from "@/lib/sessionCookie";
import { consumeRedisThrottles } from "@/lib/redisThrottle";
import { isBlockedWhenReadOnly, readOnlyReason } from "@/lib/readOnly";
import { getReadOnlyState } from "@/lib/readOnlyState";
import { isSessionActive } from "@/lib/sessions";
import { TEAM_REFUSED, teamMayCall, worksWithoutMembership } from "@/lib/teamAccess";
import { teamAccess } from "@/lib/teamAccessState";
import { cleanToken, OWN_SESSION_COOKIE, readSessionToken } from "@/lib/teamSession";

/** A slow Redis must not slow every API call: past this the request goes through uncounted. */
const THROTTLE_TIMEOUT_MS = 1500;

/** Page routes that require a registered (signed-in) user. */
const PROTECTED_PREFIXES = [
  "/home",
  "/chats",
  "/bookmarks",
  "/notifications",
  "/compose",
  "/account",
  "/admin",
  "/feedback",
];

export const config = {
  matcher: [
    "/api/:path*",
    "/home/:path*",
    "/chats/:path*",
    "/bookmarks/:path*",
    "/notifications/:path*",
    "/compose/:path*",
    "/account/:path*",
    "/admin/:path*",
    "/feedback/:path*",
  ],
};

/**
 * Whether the cookie holds a signed, unexpired token whose session has not been ended (signed out,
 * removed as a device, password reset, suspended). If the session store cannot be reached the answer
 * is "yes", like everywhere else: an outage must not lock everyone out of the app.
 */
async function hasValidSession(request: NextRequest): Promise<boolean> {
  const raw = request.cookies.get("velo_12")?.value;
  if (!raw || !process.env.JWT_SECRET) return false;
  const token = decodeURIComponent(raw).replace(/"/g, "");
  try {
    const secret = new TextEncoder().encode(process.env.JWT_SECRET);
    const { payload } = await jwtVerify(token, secret);
    return typeof payload._id === "string" && !!payload._id && (await isSessionActive(token, payload._id));
  } catch {
    return false;
  }
}

/** The account a signed cookie names, or null. Signature and expiry only: no database read. */
async function signedInUserId(request: NextRequest): Promise<string | null> {
  const raw = request.cookies.get("velo_12")?.value;
  if (!raw || !process.env.JWT_SECRET) return null;
  try {
    const token = decodeURIComponent(raw).replace(/"/g, "");
    const { payload } = await jwtVerify(token, new TextEncoder().encode(process.env.JWT_SECRET));
    return typeof payload._id === "string" && payload._id ? payload._id : null;
  } catch {
    return null;
  }
}

/** A 429 when the caller is over a limit; null when allowed. Any failure of the counter lets it through. */
async function throttleApi(request: NextRequest): Promise<NextResponse | null> {
  try {
    const redis = getRedis();
    if (!redis) return null; // REDIS_URL not set: nothing to count with
    const rules = apiThrottleRules(
      request.nextUrl.pathname,
      await signedInUserId(request),
      clientAddress(Object.fromEntries(request.headers))
    );
    if (rules.length === 0) return null;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const result = await Promise.race([
      consumeRedisThrottles(redis, rules),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), THROTTLE_TIMEOUT_MS);
      }),
    ]).finally(() => clearTimeout(timer));

    if (result && !result.allowed) {
      return NextResponse.json(
        { message: "Too many requests. Please slow down." },
        { status: 429, headers: { "Retry-After": String(result.retryAfterSeconds) } }
      );
    }
  } catch (error) {
    // Do not block app traffic if the counter is unreachable.
    console.error("API throttle error:", error);
  }
  return null;
}

/** Pages a team member has no use for: the admin tools, and chats when their role doesn't include them. */
const isClosedPage = (pathname: string, chats: boolean) =>
  /^\/admin(\/|$)/.test(pathname) || (!chats && /^\/chats(\/|$)/.test(pathname));

/**
 * Someone acting as an organization may only do what their role allows. Null lets the request go on.
 * When the membership can't be read the answer is no: unlike a sign-in check, this guards someone else's account.
 */
async function gateTeamMember(request: NextRequest): Promise<NextResponse | null> {
  const { pathname } = request.nextUrl;
  const claims = await readSessionToken(cleanToken(request.cookies.get("velo_12")?.value));
  if (!claims?.actorId || worksWithoutMembership(pathname)) return null;
  const isApi = pathname.startsWith("/api/");
  try {
    // Never from memory: another server instance may have made the change, and the member's page reloads right after it.
    const access = await teamAccess(claims.userId, claims.actorId, { fresh: true });
    if (!access) {
      return isApi
        ? NextResponse.json({ message: "login", code: "team_ended" }, { status: 401 })
        : NextResponse.redirect(new URL("/accounts/switch", request.url));
    }
    if (isApi) {
      return teamMayCall(access, request.method, pathname)
        ? null
        : NextResponse.json({ message: TEAM_REFUSED, code: "team_role" }, { status: 403 });
    }
    return isClosedPage(pathname, access.chats) ? NextResponse.redirect(new URL("/home", request.url)) : null;
  } catch (error) {
    console.error("Team check failed:", error);
    return isApi ? NextResponse.json({ message: "Please try again in a moment." }, { status: 503 }) : null;
  }
}

export default async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const refused = await gateTeamMember(request);
  if (refused) return refused;
  if (PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "/"))) {
    if (await hasValidSession(request)) {
      const response = NextResponse.next();
      // Someone signed in normally while another person's session was still set aside: forget that one.
      const claims = await readSessionToken(cleanToken(request.cookies.get("velo_12")?.value));
      if (claims && !claims.actorId && request.cookies.has(OWN_SESSION_COOKIE)) {
        response.cookies.set(OWN_SESSION_COOKIE, "", clearedSessionCookieOptions());
      }
      return response;
    }
    // Acting as an organization ended, but the person's own sign-in is still here: back to that.
    if (request.cookies.has(OWN_SESSION_COOKIE)) return NextResponse.redirect(new URL("/accounts/switch", request.url));
    // Phones meet the welcome screen first; everyone else goes straight to the form.
    const loginUrl = new URL(
      prefersWelcome(request.headers.get("user-agent")) ? "/accounts" : "/accounts/login",
      request.url
    );
    loginUrl.searchParams.set("backto", pathname + search);
    const redirect = NextResponse.redirect(loginUrl);
    // A cookie that is present but no longer good (expired, signed out elsewhere) would only be
    // sent again and again; drop it.
    if (request.cookies.has("velo_12")) {
      redirect.cookies.set("velo_12", "", clearedSessionCookieOptions());
    }
    return redirect;
  }

  // Read-only mode (whole site or this account): writes stop here, reads go on.
  if (pathname.startsWith("/api/") && isBlockedWhenReadOnly(request.method, pathname)) {
    const message = readOnlyReason(await getReadOnlyState(await signedInUserId(request)));
    if (message) return NextResponse.json({ message, code: "read_only" }, { status: 403 });
  }

  if (isThrottledApiPath(pathname)) {
    return (await throttleApi(request)) ?? NextResponse.next();
  }
  return NextResponse.next();
}
