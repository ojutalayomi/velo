import { ObjectId, type Collection, type Document } from "mongodb";

import { MongoDBClient } from "@/lib/mongodb";
import { buildAffiliationInvite } from "@/lib/affiliationNotice";
import type { AffiliatePerson } from "@/lib/types/user";
import { USERNAME_REGEX } from "@/lib/usernameRules";
import { sendVerificationMail } from "@/lib/verificationMail";
import { accountNames } from "@/lib/verificationRules";

/*
 * People who belong to a verified organization: it invites, they accept, either side can end it.
 * It never gives a badge. Whether the organization is verified is looked up when it is shown, so
 * everything disappears with its badge and comes back with it, with nothing to clean up.
 */
export type AffiliationDoc = {
  _id: ObjectId;
  orgId: string;
  userId: string;
  status: "invited" | "active" | "declined";
  /** When it got this status. */
  at: Date;
};

/** People and open invitations together. */
export const MAX_AFFILIATES = 100;
/** A person who declined is left alone this long. */
export const REINVITE_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

export type Result = { ok: true } | { ok: false; status: number; message: string };
const no = (status: number, message: string): Result => ({ ok: false, status, message });

let indexes: Promise<unknown> | null = null;
async function open() {
  const client = await new MongoDBClient().init();
  const db = await client.getDb();
  const rows: Collection<AffiliationDoc> = db.collection("Affiliations");
  indexes ??= Promise.all([
    rows.createIndex({ orgId: 1, userId: 1 }, { unique: true, name: "one_per_pair" }),
    rows.createIndex({ userId: 1 }, { unique: true, partialFilterExpression: { status: "active" }, name: "one_organization" }),
    rows.createIndex({ userId: 1, status: 1 }, { name: "affiliations_of_user" }),
  ]).catch((error) => {
    indexes = null;
    throw error;
  });
  await indexes;
  return { rows, users: db.collection("Users"), blocks: db.collection("Blocked_Users"), notifications: db.collection("Notifications") };
}

const PERSON = { name: 1, firstname: 1, lastname: 1, username: 1, displayPicture: 1, verified: 1, verifiedKind: 1, suspended: 1 };
const person = (user: Document): AffiliatePerson => ({
  _id: String(user._id),
  ...accountNames(user),
  displayPicture: typeof user.displayPicture === "string" ? user.displayPicture : "",
  verified: user.verified === true,
});
export const isOrganization = (user: Document | null | undefined): boolean =>
  user?.verified === true && user.verifiedKind === "organization" && user.suspended !== true;

const isDuplicate = (error: unknown) => (error as { code?: number } | null)?.code === 11000;
const byId = (id: string) => ({ _id: new ObjectId(id) });

async function people(users: Collection, ids: string[]): Promise<Map<string, Document>> {
  const found = await users
    .find({ _id: { $in: ids.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id)) } }, { projection: PERSON })
    .toArray();
  return new Map(found.map((user) => [String(user._id), user]));
}

/** An organization asks someone to be listed. Nothing shows until they accept. */
export async function inviteAffiliate(orgId: string, username: string): Promise<Result> {
  const { rows, users, blocks, notifications } = await open();
  const org = await users.findOne(byId(orgId), { projection: PERSON });
  if (!org || !isOrganization(org)) return no(403, "Only verified organizations can invite people.");
  const handle = username.trim().replace(/^@/, "");
  const target = USERNAME_REGEX.test(handle)
    ? await users.findOne(
        { username: { $regex: `^${handle}$`, $options: "i" }, isEmailConfirmed: { $ne: false }, suspended: { $ne: true } },
        { projection: PERSON }
      )
    : null;
  if (!target) return no(404, "There is no account with that username.");
  const userId = String(target._id);
  if (userId === orgId) return no(400, "You can't invite your own account.");
  if (await blocks.findOne({ $or: [{ blockerId: orgId, blockedId: userId }, { blockerId: userId, blockedId: orgId }] })) {
    return no(403, "You can't invite this person.");
  }
  if ((await rows.countDocuments({ orgId, status: { $ne: "declined" } })) >= MAX_AFFILIATES) {
    return no(409, `An organization can list up to ${MAX_AFFILIATES} people.`);
  }
  const now = new Date();
  try {
    // Matches only an old refusal; otherwise it adds a row, which the index refuses when there is one.
    await rows.updateOne(
      { orgId, userId, status: "declined", at: { $lte: new Date(now.getTime() - REINVITE_AFTER_MS) } },
      { $set: { status: "invited", at: now } },
      { upsert: true }
    );
  } catch (error) {
    if (!isDuplicate(error)) throw error;
    const row = await rows.findOne({ orgId, userId });
    if (row?.status === "active") return no(409, "This person is already listed.");
    return row?.status === "declined"
      ? no(409, "This person declined. You can ask again 30 days after that.")
      : no(409, "You already invited this person.");
  }
  try {
    const notice = buildAffiliationInvite(userId, person(org), now);
    await notifications.updateOne({ dedupeKey: notice.dedupeKey }, { $setOnInsert: notice }, { upsert: true });
  } catch (error) {
    console.error("Could not add an affiliation notification:", error); // the email and settings still show it
  }
  await sendVerificationMail(userId, { kind: "affiliation_invite", organization: person(org).name });
  return { ok: true };
}

const forgetNotice = async (notifications: Collection, orgId: string, userId: string) => {
  await notifications
    .deleteOne({ dedupeKey: buildAffiliationInvite(userId, { _id: orgId }).dedupeKey })
    .catch((error) => console.error("Could not remove an affiliation notification:", error));
};

/** The invited person's answer. A person belongs to one organization at a time. */
export async function answerInvitation(userId: string, orgId: string, accept: boolean): Promise<Result> {
  const { rows, users, notifications } = await open();
  if (!ObjectId.isValid(orgId)) return no(404, "This invitation is no longer open.");
  if (accept && !isOrganization(await users.findOne(byId(orgId), { projection: PERSON }))) {
    return no(409, "This organization isn't verified right now.");
  }
  try {
    const result = await rows.updateOne(
      { orgId, userId, status: "invited" },
      { $set: { status: accept ? "active" : "declined", at: new Date() } }
    );
    if (!result.matchedCount) return no(404, "This invitation is no longer open.");
  } catch (error) {
    if (isDuplicate(error)) return no(409, "You already belong to an organization. Leave it first.");
    throw error;
  }
  await forgetNotice(notifications, orgId, userId);
  return { ok: true };
}

/** Ends it from either side: remove someone, take an invitation back, or leave. A refusal stays on record. */
export async function endAffiliation(orgId: string, userId: string): Promise<Result> {
  const { rows, notifications } = await open();
  const { deletedCount } = await rows.deleteOne({ orgId, userId, status: { $ne: "declined" } });
  if (!deletedCount) return no(404, "That was already removed.");
  await forgetNotice(notifications, orgId, userId);
  return { ok: true };
}

export type MyAffiliation = {
  /** This account is a verified organization and may invite. */
  organization: boolean;
  people: (AffiliatePerson & { status: "invited" | "active" })[];
  invitations: AffiliatePerson[];
  /** `shown` is false while the organization is not verified. */
  belongsTo: (AffiliatePerson & { shown: boolean }) | null;
};

/** What the settings page shows, for both sides. */
export async function getMyAffiliation(userId: string): Promise<MyAffiliation> {
  const { rows, users } = await open();
  const [me, mine, theirs] = await Promise.all([
    users.findOne(byId(userId), { projection: PERSON }),
    rows.find({ orgId: userId, status: { $ne: "declined" } }).sort({ at: -1 }).limit(MAX_AFFILIATES * 2).toArray(),
    rows.find({ userId, status: { $ne: "declined" } }).sort({ at: -1 }).limit(50).toArray(),
  ]);
  const known = await people(users, [...mine.map((r) => r.userId), ...theirs.map((r) => r.orgId)]);
  const current = theirs.find((r) => r.status === "active");
  const org = current && known.get(current.orgId);
  return {
    organization: isOrganization(me),
    people: mine.flatMap((r) => {
      const user = known.get(r.userId);
      return user ? [{ ...person(user), status: r.status as "invited" | "active" }] : [];
    }),
    invitations: theirs.flatMap((r) => {
      const inviter = known.get(r.orgId);
      return r.status === "invited" && inviter && isOrganization(inviter) ? [person(inviter)] : [];
    }),
    belongsTo: org ? { ...person(org), shown: isOrganization(org) } : null,
  };
}

/** The public list of a verified organization, or null when there is no such organization. */
export async function listAffiliates(username: string): Promise<AffiliatePerson[] | null> {
  const { rows, users } = await open();
  const org = await users.findOne({ username }, { projection: PERSON });
  if (!org || !isOrganization(org)) return null;
  const found = await rows.find({ orgId: String(org._id), status: "active" }).sort({ at: 1 }).limit(MAX_AFFILIATES * 2).toArray();
  const known = await people(users, found.map((r) => r.userId));
  return found.flatMap((r) => {
    const user = known.get(r.userId);
    return user && user.suspended !== true ? [person(user)] : [];
  });
}

/** What a profile says about it. Never fails the profile. */
export async function profileAffiliation(user: Document): Promise<{ affiliation?: AffiliatePerson; affiliateCount?: number }> {
  try {
    const { rows, users } = await open();
    const id = String(user._id);
    const [row, affiliateCount] = await Promise.all([
      rows.findOne({ userId: id, status: "active" }),
      isOrganization(user) ? rows.countDocuments({ orgId: id, status: "active" }) : undefined,
    ]);
    const org = row && (await users.findOne(byId(row.orgId), { projection: PERSON }));
    return {
      ...(org && isOrganization(org) ? { affiliation: person(org) } : {}),
      ...(affiliateCount ? { affiliateCount } : {}),
    };
  } catch (error) {
    console.error("Could not read an affiliation:", error);
    return {};
  }
}
