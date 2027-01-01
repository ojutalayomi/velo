import { NextRequest, NextResponse } from "next/server";

import { consumeThrottles } from "@/lib/authThrottle";
import { MongoDBClient } from "@/lib/mongodb";
import {
  answerTeamInvitation,
  changeRole,
  getTeamView,
  inviteMember,
  leaveTeam,
  removeMember,
  setEditorsReadChats,
  setTeamNotify,
  type Asker,
  type Result,
} from "@/lib/team";
import { teamAccess } from "@/lib/teamAccessState";
import { isTeamRole, type TeamAccess } from "@/lib/teamRules";
import { getTeamActorId } from "@/lib/teamSession";
import { noStore, readBody, requireUser } from "@/lib/twoFactorRoute";

/** `accountId` is the account in use: the person's own, or the organization they are acting as. */
type Caller = { accountId: string; access: TeamAccess | null; asker: Asker };

/** Runs one action for whoever is asking and answers with how things stand after it. */
async function handle(action?: (caller: Caller) => Promise<Result>) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  try {
    const actorId = await getTeamActorId();
    const access = actorId ? await teamAccess(auth.userId, actorId, { fresh: true }) : null;
    if (actorId && !access) return NextResponse.json({ message: "You are no longer in this team." }, { status: 403 });
    const caller: Caller = {
      accountId: auth.userId,
      access,
      asker: actorId && access ? { id: actorId, as: access.role } : { id: auth.userId, as: "owner" },
    };
    const result = action ? await action(caller) : null;
    if (result && !result.ok) return NextResponse.json({ message: result.message }, { status: result.status });
    return NextResponse.json({ data: await getTeamView(auth.userId, access) }, { headers: noStore });
  } catch (error) {
    console.error("Team error:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}

const invalid: Result = { ok: false, status: 400, message: "Invalid request" };
const ownAccountOnly: Result = { ok: false, status: 403, message: "Switch back to your own account first." };

/** The team of the organization in use; for a person, their invitations and the teams they are in. */
export const GET = () => handle();

/** Invite someone: POST { username, role }. */
export const POST = (request: NextRequest) =>
  handle(async ({ accountId, asker }) => {
    const { username, role } = await readBody(request);
    if (typeof username !== "string" || !username.trim() || !isTeamRole(role)) return invalid;
    const db = await (await new MongoDBClient().init()).getDb();
    const throttle = await consumeThrottles(db, [
      { name: "team-invite", subject: accountId, limit: 30, windowSeconds: 24 * 60 * 60 },
      // Inviting and taking back over and over would mail the same person each time.
      {
        name: "team-invite-person",
        subject: `${accountId}:${username.trim().replace(/^@/, "").toLowerCase().slice(0, 30)}`,
        limit: 3,
        windowSeconds: 7 * 24 * 60 * 60,
      },
    ]);
    if (!throttle.allowed) return { ok: false, status: 429, message: "Too many invitations. Please try again later." };
    return inviteMember(accountId, asker, username, role);
  });

/** PATCH { orgId, accept } answers an invitation; { orgId, notify } sets the person's own notifications about it; { userId, role } changes a role; { editorsReadChats } sets the switch. */
export const PATCH = (request: NextRequest) =>
  handle(async ({ accountId, access, asker }) => {
    const { orgId, accept, userId, role, editorsReadChats, notify } = await readBody(request);
    if (typeof orgId === "string" && typeof notify === "boolean") {
      return access ? ownAccountOnly : setTeamNotify(orgId, accountId, notify);
    }
    if (typeof orgId === "string" && typeof accept === "boolean") {
      return access ? ownAccountOnly : answerTeamInvitation(accountId, orgId, accept);
    }
    if (typeof userId === "string" && isTeamRole(role)) return changeRole(accountId, asker, userId, role);
    return typeof editorsReadChats === "boolean" ? setEditorsReadChats(accountId, asker, editorsReadChats) : invalid;
  });

/** DELETE { userId } removes a member or takes an invitation back; DELETE { orgId } leaves. */
export const DELETE = (request: NextRequest) =>
  handle(async ({ accountId, access, asker }) => {
    const { userId, orgId } = await readBody(request);
    if (typeof userId === "string") return removeMember(accountId, asker, userId);
    if (typeof orgId !== "string") return invalid;
    return access ? ownAccountOnly : leaveTeam(orgId, accountId);
  });
