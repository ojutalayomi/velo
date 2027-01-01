import { jwtVerify } from "jose";

import { SESSION_COOKIE } from "@/lib/sessionCookie";

/** While acting as an organization, the person's own session waits here to be switched back to. */
export const OWN_SESSION_COOKIE = "velo_12_own";

export const cleanToken = (raw: string | undefined): string => {
  try {
    return decodeURIComponent(raw ?? "").replace(/"/g, "");
  } catch {
    return "";
  }
};

/** What a signed token says: whose account it opens and, for a team session, who is using it. No database read. */
export async function readSessionToken(token: string): Promise<{ userId: string; actorId: string | null; exp: number } | null> {
  if (!token || !process.env.JWT_SECRET) return null;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(process.env.JWT_SECRET));
    if (typeof payload._id !== "string" || !payload._id) return null;
    return {
      userId: payload._id,
      actorId: typeof payload.by === "string" && payload.by ? payload.by : null,
      exp: typeof payload.exp === "number" ? payload.exp : 0,
    };
  } catch {
    return null;
  }
}

/** The person acting as the organization in this request (App Router), or null for an ordinary session. */
export async function getTeamActorId(): Promise<string | null> {
  try {
    const { cookies } = await import("next/headers");
    return (await readSessionToken(cleanToken((await cookies()).get(SESSION_COOKIE)?.value)))?.actorId ?? null;
  } catch {
    return null;
  }
}
