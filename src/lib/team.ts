import { ObjectId, type Collection, type Document } from "mongodb";

import { buildAffiliationInvite } from "@/lib/affiliationNotice";
import { MongoDBClient, type TokensSchema } from "@/lib/mongodb";
import { endTeamSessions, rowKey } from "@/lib/sessions";
import { forgetTeamAccess } from "@/lib/teamAccessState";
import {
  MAX_TEAM,
  mayManageMember,
  mayManageTeam,
  ROLE_LABELS,
  type TeamAccess,
  type TeamAction,
  type TeamActor,
  type TeamRole,
} from "@/lib/teamRules";
import type { AffiliatePerson } from "@/lib/types/user";
import { USERNAME_REGEX } from "@/lib/usernameRules";
import { sendVerificationMail } from "@/lib/verificationMail";
import { accountNames, isOrganization } from "@/lib/verificationRules";

/*
 * The team of a verified organization (rules: `teamRules.ts`). A member signs in as themselves and
 * switches: that starts a session for the organization's account which names the member (`Tokens.actorId`),
 * so everything that reads "who is signed in" works unchanged, and ends with the membership.
 * What the member may do is enforced in `proxy.ts` (`teamAccess.ts`) and on the socket server.
 */
type MemberDoc = { _id: ObjectId; orgId: string; userId: string; role: TeamRole; status: "invited" | "active"; at: Date; notify?: boolean };
type TeamDoc = { _id: string; editorsReadChats?: boolean };
type ActivityDoc = { _id?: ObjectId; orgId: string; actorId: string; action: string; at: Date; ref?: string; count?: number; key?: string };

export const ACTIVITY_DAYS = 90;
const ACTIVITY_SHOWN = 50;

export type Result = { ok: true } | { ok: false; status: number; message: string };
const no = (status: number, message: string): Result => ({ ok: false, status, message });
const NOT_ALLOWED = "Your role in this team doesn't allow that.";

/** Who is asking, for the organization `orgId`. `id` is the person's own account, or the organization's when it is the owner. */
export type Asker = { id: string; as: TeamActor };

let indexes: Promise<unknown> | null = null;
async function open() {
  const db = await (await new MongoDBClient().init()).getDb();
  const members: Collection<MemberDoc> = db.collection("Team_Members");
  const activity: Collection<ActivityDoc> = db.collection("Team_Activity");
  indexes ??= Promise.all([
    members.createIndex({ orgId: 1, userId: 1 }, { unique: true, name: "one_per_pair" }),
    members.createIndex({ userId: 1 }, { name: "teams_of_user" }),
    activity.createIndex({ orgId: 1, at: -1 }, { name: "recent" }),
    activity.createIndex({ key: 1 }, { unique: true, partialFilterExpression: { key: { $type: "string" } }, name: "one_row_per_day" }),
    activity.createIndex({ at: 1 }, { expireAfterSeconds: ACTIVITY_DAYS * 24 * 60 * 60, name: "old_activity" }),
  ]).catch((error) => {
    indexes = null;
    throw error;
  });
  await indexes;
  return {
    members,
    activity,
    teams: db.collection<TeamDoc>("Teams"),
    users: db.collection("Users"),
    blocks: db.collection("Blocked_Users"),
    notifications: db.collection("Notifications"),
    tokens: db.collection<TokensSchema>("Tokens"),
  };
}

const PERSON = { name: 1, firstname: 1, lastname: 1, username: 1, displayPicture: 1, verified: 1, verifiedKind: 1, suspended: 1 };
const person = (user: Document): AffiliatePerson => ({
  _id: String(user._id),
  ...accountNames(user),
  displayPicture: typeof user.displayPicture === "string" ? user.displayPicture : "",
  verified: user.verified === true,
});
const byId = (id: string) => ({ _id: new ObjectId(id) });
async function people(users: Collection, ids: string[]): Promise<Map<string, Document>> {
  const wanted = [...new Set(ids)].filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
  const found = await users.find({ _id: { $in: wanted } }, { projection: PERSON }).toArray();
  return new Map(found.map((user) => [String(user._id), user]));
}

/** Notes what a member did as the organization. Never fails what it describes. */
export async function logTeamAction(orgId: string, actorId: string | null | undefined, action: TeamAction, ref?: string): Promise<void> {
  if (!actorId) return; // the owner's own sign-in isn't a team member
  try {
    const { activity } = await open();
    const at = new Date();
    if (action === "message" || action === "profile") {
      // One line a day, with a count: a row for every message would bury the rest.
      const key = `${orgId}:${actorId}:${action}:${at.toISOString().slice(0, 10)}`;
      await activity.updateOne({ key }, { $set: { at }, $inc: { count: 1 }, $setOnInsert: { orgId, actorId, action } }, { upsert: true });
    } else {
      await activity.insertOne({ orgId, actorId, action, at, ...(ref ? { ref } : {}) });
    }
  } catch (error) {
    console.error("Could not note a team action:", error);
  }
}

/** A change to a member takes hold at once: their live connections close, and reconnect with the new rights if they still may. */
async function refreshConnections(orgId: string, filter: Document) {
  forgetTeamAccess(orgId);
  const { tokens } = await open();
  const rows = await tokens.find({ userId: orgId, actorId: { $exists: true }, ...filter }, { projection: { tokenHash: 1 } }).toArray();
  const { closeUserSockets } = await import("@/lib/socket");
  await Promise.all(rows.map((row) => closeUserSockets(orgId, { sid: rowKey(row) })));
}

export async function inviteMember(orgId: string, asker: Asker, username: string, role: TeamRole): Promise<Result> {
  if (!mayManageMember(asker.as, role)) return no(403, role === "admin" ? "Only the owner can add an admin." : NOT_ALLOWED);
  const { members, users, blocks, notifications } = await open();
  const org = await users.findOne(byId(orgId), { projection: PERSON });
  if (!org || !isOrganization(org)) return no(403, "Only verified organizations can have a team.");
  const handle = username.trim().replace(/^@/, "");
  const target = USERNAME_REGEX.test(handle)
    ? await users.findOne(
        { username: { $regex: `^${handle}$`, $options: "i" }, isEmailConfirmed: { $ne: false }, suspended: { $ne: true } },
        { projection: PERSON }
      )
    : null;
  if (!target) return no(404, "There is no account with that username.");
  const userId = String(target._id);
  if (userId === orgId) return no(400, "You can't invite the organization itself.");
  if (target.verifiedKind === "organization") return no(400, "Invite a person's own account, not an organization.");
  if (await blocks.findOne({ $or: [{ blockerId: orgId, blockedId: userId }, { blockerId: userId, blockedId: orgId }] })) {
    return no(403, "You can't invite this person.");
  }
  const existing = await members.findOne({ orgId, userId });
  if (existing) return no(409, existing.status === "active" ? "This person is already in the team." : "You already invited this person.");

  const _id = new ObjectId();
  const now = new Date();
  try {
    await members.insertOne({ _id, orgId, userId, role, status: "invited", at: now });
  } catch (error) {
    if ((error as { code?: number } | null)?.code === 11000) return no(409, "You already invited this person.");
    throw error;
  }
  // Counted after adding, by order of arrival, so two invitations sent at once can't both take the last place.
  const first = await members.find({ orgId }, { projection: { _id: 1 } }).sort({ _id: 1 }).limit(MAX_TEAM).toArray();
  if (!first.some((row) => row._id.equals(_id)) && (await members.countDocuments({ orgId })) > MAX_TEAM) {
    await members.deleteOne({ _id });
    return no(409, `A team can have up to ${MAX_TEAM} people, including open invitations.`);
  }
  try {
    const notice = buildAffiliationInvite(userId, person(org), now, "team_invite");
    await notifications.updateOne({ dedupeKey: notice.dedupeKey }, { $setOnInsert: notice }, { upsert: true });
  } catch (error) {
    console.error("Could not add a team notification:", error); // the email and settings still show it
  }
  await sendVerificationMail(userId, { kind: "team_invite", organization: person(org).name, role: ROLE_LABELS[role] });
  await logTeamAction(orgId, asker.id, "invited", userId);
  return { ok: true };
}

const forgetNotice = async (notifications: Collection, orgId: string, userId: string) => {
  await notifications
    .deleteOne({ dedupeKey: buildAffiliationInvite(userId, { _id: orgId }, undefined, "team_invite").dedupeKey })
    .catch((error) => console.error("Could not remove a team notification:", error));
};

/** The invited person's answer. Declining removes the invitation. */
export async function answerTeamInvitation(userId: string, orgId: string, accept: boolean): Promise<Result> {
  const { members, users, notifications } = await open();
  const gone = no(404, "This invitation is no longer open.");
  if (!ObjectId.isValid(orgId)) return gone;
  const open_ = { orgId, userId, status: "invited" as const };
  if (accept) {
    if (!isOrganization(await users.findOne(byId(orgId), { projection: PERSON }))) return no(409, "This organization isn't verified right now.");
    const { matchedCount } = await members.updateOne(open_, { $set: { status: "active", at: new Date() } });
    if (!matchedCount) return gone;
    forgetTeamAccess(orgId);
    await logTeamAction(orgId, userId, "joined");
  } else if (!(await members.deleteOne(open_)).deletedCount) return gone;
  await forgetNotice(notifications, orgId, userId);
  return { ok: true };
}

/** Removes a member or takes an invitation back. Their sessions as the organization end at once. */
export async function removeMember(orgId: string, asker: Asker, userId: string): Promise<Result> {
  const { members, notifications } = await open();
  const member = await members.findOne({ orgId, userId });
  if (!member) return no(404, "That person is no longer in the team.");
  if (!mayManageMember(asker.as, member.role)) return no(403, member.role === "admin" ? "Only the owner can remove an admin." : NOT_ALLOWED);
  // The role is in the filter: someone made an admin meanwhile is not removed by another admin.
  if (!(await members.deleteOne({ orgId, userId, role: member.role })).deletedCount) return no(409, "That changed just now. Try again.");
  await endMembership(orgId, userId);
  await forgetNotice(notifications, orgId, userId);
  await logTeamAction(orgId, asker.id, "removed", userId);
  return { ok: true };
}

export async function leaveTeam(orgId: string, userId: string): Promise<Result> {
  const { members } = await open();
  if (!(await members.deleteOne({ orgId, userId, status: "active" })).deletedCount) return no(404, "You already left this team.");
  await endMembership(orgId, userId);
  await logTeamAction(orgId, userId, "left");
  return { ok: true };
}

async function endMembership(orgId: string, userId: string) {
  forgetTeamAccess(orgId);
  await endTeamSessions({ userId: orgId, actorId: userId });
}

export async function changeRole(orgId: string, asker: Asker, userId: string, role: TeamRole): Promise<Result> {
  if (asker.as !== "owner") return no(403, "Only the owner can change roles.");
  const { members } = await open();
  const { matchedCount, modifiedCount } = await members.updateOne({ orgId, userId }, { $set: { role } });
  if (!matchedCount) return no(404, "That person is no longer in the team.");
  if (modifiedCount) {
    await refreshConnections(orgId, { actorId: userId });
    await logTeamAction(orgId, asker.id, `role_${role}`, userId);
  }
  return { ok: true };
}

/** Whether a member gets the organization's push notifications on their own devices (`teamPush.ts`). Off until they ask. */
export async function setTeamNotify(orgId: string, userId: string, on: boolean): Promise<Result> {
  const { members } = await open();
  const { matchedCount } = await members.updateOne({ orgId, userId, status: "active" }, { $set: { notify: on } });
  return matchedCount ? { ok: true } : no(404, "You are no longer in this team.");
}

/** Whether editors may open, read and send chats. */
export async function setEditorsReadChats(orgId: string, asker: Asker, on: boolean): Promise<Result> {
  if (!mayManageTeam(asker.as)) return no(403, NOT_ALLOWED);
  const { teams, members } = await open();
  await teams.updateOne({ _id: orgId }, { $set: { editorsReadChats: on } }, { upsert: true });
  const editors = await members.find({ orgId, role: "editor" }, { projection: { userId: 1 } }).toArray();
  await refreshConnections(orgId, { actorId: { $in: editors.map((row) => row.userId) } });
  await logTeamAction(orgId, asker.id, on ? "chats_on" : "chats_off");
  return { ok: true };
}

export type TeamPerson = AffiliatePerson & { role: TeamRole; status: "invited" | "active"; canManage: boolean };
export type TeamActivity = { id: string; who: AffiliatePerson | null; action: string; at: string; count: number; postId?: string; target?: string };
export type TeamView = {
  /** The organization whose team this is, seen by its owner or by a member acting as it. */
  team: { you: TeamActor; people: TeamPerson[]; editorsReadChats: boolean; activity: TeamActivity[] } | null;
  /** For a person's own account. */
  invitations: (AffiliatePerson & { role: TeamRole })[];
  /** `open` is false while the organization isn't verified: nobody can switch to it then. */
  memberOf: (AffiliatePerson & { role: TeamRole; open: boolean; notify: boolean })[];
};

const POST_ACTIONS = new Set<string>(["post", "comment", "share", "edit"] satisfies TeamAction[]);

export async function getTeamView(accountId: string, acting: TeamAccess | null): Promise<TeamView> {
  const { members, teams, users, activity } = await open();
  const account = await users.findOne(byId(accountId), { projection: PERSON });
  if (acting || isOrganization(account)) {
    const you: TeamActor = acting?.role ?? "owner";
    const [rows, settings, events] = await Promise.all([
      members.find({ orgId: accountId }).sort({ at: 1 }).toArray(),
      teams.findOne({ _id: accountId }),
      activity.find({ orgId: accountId }).sort({ at: -1 }).limit(ACTIVITY_SHOWN).toArray(),
    ]);
    const aboutPeople = events.filter((e) => e.ref && !POST_ACTIONS.has(e.action));
    const known = await people(users, [...rows.map((r) => r.userId), ...events.map((e) => e.actorId), ...aboutPeople.map((e) => e.ref as string)]);
    return {
      team: {
        you,
        editorsReadChats: settings?.editorsReadChats !== false,
        people: rows.flatMap((r) => {
          const user = known.get(r.userId);
          return user ? [{ ...person(user), role: r.role, status: r.status, canManage: mayManageMember(you, r.role) }] : [];
        }),
        activity: events.map((e) => {
          const who = e.actorId === accountId ? null : known.get(e.actorId);
          const target = e.ref ? known.get(e.ref) : undefined;
          return {
            id: String(e._id),
            who: who ? person(who) : null,
            action: e.action,
            at: e.at.toISOString(),
            count: e.count ?? 1,
            ...(e.ref && POST_ACTIONS.has(e.action) ? { postId: e.ref } : {}),
            ...(target ? { target: person(target).username } : {}),
          };
        }),
      },
      invitations: [],
      memberOf: [],
    };
  }
  const mine = await members.find({ userId: accountId }).sort({ at: -1 }).limit(50).toArray();
  const known = await people(users, mine.map((r) => r.orgId));
  return {
    team: null,
    invitations: mine.flatMap((r) => {
      const org = known.get(r.orgId);
      return r.status === "invited" && org && isOrganization(org) ? [{ ...person(org), role: r.role }] : [];
    }),
    memberOf: mine.flatMap((r) => {
      const org = known.get(r.orgId);
      return r.status === "active" && org ? [{ ...person(org), role: r.role, open: isOrganization(org), notify: r.notify === true }] : [];
    }),
  };
}
