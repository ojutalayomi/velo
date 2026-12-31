import { NextRequest, NextResponse } from "next/server";

import { answerInvitation, endAffiliation, getMyAffiliation, inviteAffiliate, type Result } from "@/lib/affiliations";
import { consumeThrottles } from "@/lib/authThrottle";
import { MongoDBClient } from "@/lib/mongodb";
import { noStore, readBody, requireUser } from "@/lib/twoFactorRoute";

/** Runs one action for the signed-in person and answers with how things stand after it. */
async function handle(action?: (userId: string) => Promise<Result>) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  try {
    const result = action ? await action(auth.userId) : null;
    if (result && !result.ok) return NextResponse.json({ message: result.message }, { status: result.status });
    return NextResponse.json({ data: await getMyAffiliation(auth.userId) }, { headers: noStore });
  } catch (error) {
    console.error("Affiliation error:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}

const invalid: Result = { ok: false, status: 400, message: "Invalid request" };

/** The people of my organization, my invitations and the organization I belong to. */
export const GET = () => handle();

/** Invite someone: POST { username }. Verified organizations only. */
export const POST = (request: NextRequest) =>
  handle(async (userId) => {
    const { username } = await readBody(request);
    if (typeof username !== "string" || !username.trim()) return invalid;
    const db = await (await new MongoDBClient().init()).getDb();
    const throttle = await consumeThrottles(db, [
      { name: "affiliation-invite", subject: userId, limit: 60, windowSeconds: 24 * 60 * 60 },
      // Inviting and taking back over and over would mail the same person each time.
      {
        name: "affiliation-invite-person",
        subject: `${userId}:${username.trim().replace(/^@/, "").toLowerCase().slice(0, 30)}`,
        limit: 3,
        windowSeconds: 7 * 24 * 60 * 60,
      },
    ]);
    if (!throttle.allowed) return { ok: false, status: 429, message: "Too many invitations. Please try again later." };
    return inviteAffiliate(userId, username);
  });

/** Answer an invitation: PATCH { orgId, accept }. */
export const PATCH = (request: NextRequest) =>
  handle(async (userId) => {
    const { orgId, accept } = await readBody(request);
    return typeof orgId === "string" && typeof accept === "boolean" ? answerInvitation(userId, orgId, accept) : invalid;
  });

/** Remove a person from my organization, or take an invitation back (DELETE { userId }), or leave (DELETE { orgId }). */
export const DELETE = (request: NextRequest) =>
  handle(async (me) => {
    const { userId, orgId } = await readBody(request);
    if (typeof userId === "string") return endAffiliation(me, userId);
    return typeof orgId === "string" ? endAffiliation(orgId, me) : invalid;
  });
