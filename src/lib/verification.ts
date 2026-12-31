import { MongoServerError, ObjectId, type Collection, type Db } from "mongodb";

import { MongoDBClient } from "@/lib/mongodb";
import { isPaystackConfigured, type SavedCard } from "@/lib/paystack";
import { DEFAULT_BADGE } from "@/lib/verificationBadges";
import { sendVerificationMail } from "@/lib/verificationMail";
import {
  accountNames,
  canRenew,
  nextExpiry,
  REAPPLY_AFTER_MS,
  renewWindow,
  sameNames,
  type AccountNames,
  type ApplicationInput,
  type PackageInput,
  type RequestStatus,
  type VerificationKind,
  type VerificationPackage,
  type VerificationStatus,
} from "@/lib/verificationRules";

/*
 * Who is verified, why and until when. `Users.verified` is still what every badge reads; this file
 * is the only place that sets it, from the person's row in `Verifications`. Someone verified before
 * this existed has no row: they count as verified by an admin, with no end.
 *
 * The badge vouches for a name. `approvedName` is the one an admin agreed to; while the account is
 * called something else there is no badge, though the period keeps running.
 */
export type NameCheck = AccountNames & { status: "waiting" | "refused"; note?: string; at: Date };

/** `badge` and `government` are missing on packages made before they existed. */
export type PackageDoc = Omit<PackageInput, "badge" | "government"> & { badge?: string; government?: boolean; _id: ObjectId; createdAt: Date; updatedAt: Date };

export type RequestDoc = ApplicationInput & {
  _id: ObjectId;
  userId: string;
  packageId: ObjectId;
  kind: VerificationKind;
  status: RequestStatus;
  /** Present while the request is pending or approved: one such request per person. */
  open?: true;
  note?: string;
  reviewedBy?: string;
  reviewedAt?: Date;
  createdAt: Date;
};

export type AutoRenew = { amount: number; months: number; card: SavedCard };

export type VerificationDoc = {
  _id: ObjectId;
  userId: string;
  active: boolean;
  source: "admin" | "free" | "paid";
  kind: VerificationKind;
  packageId?: ObjectId;
  packageName: string;
  startedAt: Date;
  expiresAt: Date | null;
  /** What has already been counted into `expiresAt`, so nothing is applied twice. */
  references: string[];
  reminded?: string[];
  autoRenew?: AutoRenew;
  endedAt?: Date;
  government?: boolean;
  /** The application behind the period that runs now. */
  requestId?: ObjectId;
  approvedName?: AccountNames;
  /** The new name an admin has to look at, or has refused. */
  nameCheck?: NameCheck;
};

export type PaymentDoc = {
  _id: ObjectId;
  reference: string;
  userId: string;
  requestId: ObjectId;
  packageId: ObjectId;
  packageName: string;
  /** What was asked for, in kobo. A payment of less is never accepted. */
  amount: number;
  currency: string;
  months: number;
  autoRenew: boolean;
  automatic: boolean;
  status: "open" | "paid" | "failed";
  /** Paid, but the approval had been withdrawn: the money has to go back by hand. */
  needsRefund?: boolean;
  createdAt: Date;
  paidAt?: Date;
};

export type VerificationCollections = {
  db: Db;
  packages: Collection<PackageDoc>;
  requests: Collection<RequestDoc>;
  verifications: Collection<VerificationDoc>;
  payments: Collection<PaymentDoc>;
  users: Collection;
};

export const isDuplicateKey = (error: unknown) => error instanceof MongoServerError && error.code === 11000;

let indexes: Promise<unknown> | null = null;

export async function verificationCollections(): Promise<VerificationCollections> {
  const db = await (await new MongoDBClient().init()).getDb();
  const all = {
    db,
    packages: db.collection<PackageDoc>("Verification_Packages"),
    requests: db.collection<RequestDoc>("Verification_Requests"),
    verifications: db.collection<VerificationDoc>("Verifications"),
    payments: db.collection<PaymentDoc>("Verification_Payments"),
    users: db.collection("Users"),
  };
  // These are rules, not only speed: one open request and one row per person, one row per payment.
  indexes ??= Promise.all([
    all.requests.createIndex({ userId: 1 }, { unique: true, partialFilterExpression: { open: true }, name: "one_open_request" }),
    all.requests.createIndex({ status: 1, createdAt: 1 }, { name: "requests_by_status" }),
    all.requests.createIndex({ userId: 1, createdAt: -1 }, { name: "requests_by_user" }),
    all.verifications.createIndex({ userId: 1 }, { unique: true, name: "one_verification" }),
    all.verifications.createIndex({ active: 1, expiresAt: 1 }, { name: "verifications_ending" }),
    all.payments.createIndex({ reference: 1 }, { unique: true, name: "one_payment" }),
  ]).catch((error) => {
    indexes = null;
    throw error;
  });
  await indexes;
  return all;
}

export const publicPackage = (doc: PackageDoc): VerificationPackage => ({
  _id: String(doc._id),
  name: doc.name,
  description: doc.description,
  kind: doc.kind,
  price: doc.price,
  months: doc.months,
  active: doc.active,
  badge: doc.badge ?? DEFAULT_BADGE,
  government: doc.government === true,
});

/**
 * The badge of each of these people, without those who have the usual tick. Read from the package
 * they are on now, so a changed package shows on everyone at once.
 */
export async function badgesOf(userIds: string[]): Promise<Record<string, string>> {
  const { verifications, packages } = await verificationCollections();
  const rows = await verifications
    .find({ userId: { $in: userIds }, active: true, packageId: { $exists: true } }, { projection: { userId: 1, packageId: 1 } })
    .toArray();
  if (rows.length === 0) return {};
  const found = await packages.find({ _id: { $in: rows.map((row) => row.packageId!) } }, { projection: { badge: 1 } }).toArray();
  const byPackage = new Map(found.map((pkg) => [String(pkg._id), pkg.badge]));
  return Object.fromEntries(
    rows.flatMap((row) => {
      const badge = byPackage.get(String(row.packageId));
      return badge && badge !== DEFAULT_BADGE ? [[row.userId, badge]] : [];
    })
  );
}

/** Makes the badge match the person's row. */
async function syncBadge({ verifications, users }: VerificationCollections, userId: string) {
  if (!ObjectId.isValid(userId)) return;
  const _id = new ObjectId(userId);
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = await verifications.findOne({ userId });
    const user = row && (await users.findOne({ _id }, { projection: NAME_FIELDS }));
    if (!row || !user) return;
    if (!row.active || (row.approvedName && !sameNames(row.approvedName, accountNames(user)))) {
      await users.updateOne({ _id }, NO_BADGE);
      return;
    }
    // Only for the name just checked: a rename in between must not end up with the badge.
    const result = await users.updateOne(
      { _id, name: user.name ?? null, username: user.username ?? null },
      { $set: { verified: true, verifiedKind: row.kind, verifiedGovernment: row.government === true } }
    );
    if (result.matchedCount) return;
  }
  throw new Error("Could not update the badge: the name kept changing");
}

const NAME_FIELDS = { name: 1, firstname: 1, lastname: 1, username: 1 };
const NO_BADGE = { $set: { verified: false }, $unset: { verifiedKind: "" as const, verifiedGovernment: "" as const } };
const BY_ADMIN = { source: "admin", kind: "individual", packageName: "Verified by OyaGist", expiresAt: null, government: false } as const;

/** Writes to someone's row, making one that gives no badge by itself when there is none. */
async function setOnRow({ verifications }: VerificationCollections, userId: string, set: Partial<VerificationDoc>, unset: "nameCheck"[] = []) {
  const active = set.active === undefined ? { active: false } : {};
  const update = {
    $set: set,
    $setOnInsert: { ...BY_ADMIN, ...active, startedAt: new Date(), references: [] },
    ...(unset.length ? { $unset: { nameCheck: "" as const } } : {}),
  };
  try {
    await verifications.updateOne({ userId }, update, { upsert: true });
  } catch (error) {
    if (!isDuplicateKey(error)) throw error; // made by another request at the same moment
    await verifications.updateOne({ userId }, update, { upsert: true });
  }
}

const readNames = async ({ users }: VerificationCollections, userId: string): Promise<AccountNames> =>
  accountNames((await users.findOne({ _id: new ObjectId(userId) }, { projection: NAME_FIELDS })) ?? {});

/**
 * Before a new name is saved. Says whether the badge has to come off, in the same write as the name,
 * so there is no moment with both. `watched` means `settleNames` must run after the write.
 */
export async function checkNameChange(
  userId: string,
  user: { verified?: unknown } & Record<string, unknown>,
  next: AccountNames
): Promise<{ watched: boolean; removeBadge: boolean }> {
  const all = await verificationCollections();
  const [row, approved] = await Promise.all([
    all.verifications.findOne({ userId }),
    all.requests.findOne({ userId, status: "approved" }),
  ]);
  if (!row?.active && !approved && user.verified !== true) return { watched: false, removeBadge: false };
  let agreed = row?.approvedName;
  if (!agreed) {
    // Verified or approved before names were kept: the name they have now is the one that counts.
    agreed = accountNames(user);
    if (row) await all.verifications.updateOne({ userId, approvedName: { $exists: false } }, { $set: { approvedName: agreed } });
    else await setOnRow(all, userId, { active: user.verified === true, approvedName: agreed });
  }
  return { watched: true, removeBadge: !sameNames(agreed, next) };
}

/** After a name was saved: asks an admin to look at it, or gives the badge back if it is the approved one. */
export async function settleNames(userId: string): Promise<void> {
  const all = await verificationCollections();
  const [row, names] = [await all.verifications.findOne({ userId }), await readNames(all, userId)];
  if (!row?.approvedName) return;
  if (sameNames(row.approvedName, names)) {
    await all.verifications.updateOne({ userId }, { $unset: { nameCheck: "" } });
  } else if (!row.nameCheck || !sameNames(row.nameCheck, names)) {
    await all.verifications.updateOne({ userId }, { $set: { nameCheck: { ...names, status: "waiting", at: new Date() } } });
  }
  await syncBadge(all, userId);
}

/** Going back to the approved username is allowed at any time, or a refusal would last 30 days. */
export async function isApprovedUsername(userId: string, username: string): Promise<boolean> {
  const { verifications } = await verificationCollections();
  const row = await verifications.findOne({ userId, nameCheck: { $exists: true } });
  return row?.approvedName?.username.toLowerCase() === username.toLowerCase();
}

/** An admin's answer to a new name. `seen` is what was on their screen: nothing else is approved. */
export async function reviewNames(userId: string, approve: boolean, note: string, seen: AccountNames): Promise<Outcome> {
  const all = await verificationCollections();
  if (!ObjectId.isValid(userId)) return refuse(404, "Account not found.");
  const now = await readNames(all, userId);
  const reviewed =
    now.name === seen.name &&
    now.username === seen.username &&
    (await all.verifications.updateOne(
      { userId, "nameCheck.status": "waiting" },
      approve
        ? { $set: { approvedName: seen }, $unset: { nameCheck: "" } }
        : { $set: { nameCheck: { ...seen, status: "refused", note, at: new Date() } } }
    ));
  if (!reviewed || !reviewed.matchedCount) return refuse(409, "The name changed again or was already decided. Check it once more.");
  await settleNames(userId); // also catches a rename at this very moment
  const row = await all.verifications.findOne({ userId });
  await sendVerificationMail(
    userId,
    approve ? { kind: "name_approved", name: seen.name, badge: row?.active === true } : { kind: "name_refused", name: seen.name, note }
  );
  return { ok: true };
}

/** An admin verifies someone by hand, with no end date. */
export async function grantByAdmin(userId: string): Promise<void> {
  const all = await verificationCollections();
  const approvedName = await readNames(all, userId);
  await all.verifications.updateOne(
    { userId },
    {
      $set: { ...BY_ADMIN, active: true, startedAt: new Date(), approvedName },
      $setOnInsert: { references: [] },
      $unset: { autoRenew: "", endedAt: "", packageId: "", requestId: "", nameCheck: "" },
    },
    { upsert: true }
  );
  await syncBadge(all, userId);
}

/** An admin takes the badge away: no more charges, and a new application is needed to come back. */
export async function revokeByAdmin(userId: string): Promise<void> {
  const all = await verificationCollections();
  await all.requests.updateMany({ userId, open: true }, { $set: { status: "revoked" }, $unset: { open: "" } });
  await all.verifications.updateOne(
    { userId },
    {
      $set: { active: false, endedAt: new Date() },
      $setOnInsert: { ...BY_ADMIN, startedAt: new Date(), references: [] },
      $unset: { autoRenew: "", nameCheck: "", approvedName: "" },
    },
    { upsert: true }
  );
  await syncBadge(all, userId);
}

/**
 * Adds one period to someone's verification. `reference` names what it is for; the same one is
 * never counted twice, however often this runs. Returns when the verification now ends.
 */
export async function extendVerification(
  input: {
    userId: string;
    reference: string;
    source: "free" | "paid";
    kind: VerificationKind;
    government: boolean;
    requestId: ObjectId;
    packageId: ObjectId;
    packageName: string;
    months: number | null;
    /** Undefined leaves automatic renewal as it is; null turns it off. */
    autoRenew?: AutoRenew | null;
  },
  now: Date = new Date()
): Promise<Date | null> {
  const all = await verificationCollections();
  const { userId, reference } = input;
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = await all.verifications.findOne({ userId });
    if (row?.references.includes(reference)) {
      await syncBadge(all, userId); // a crash right after the row was written is put right here
      return row.expiresAt;
    }
    const running = row?.active ? row : null;
    // Never shorten a verification that has no end.
    const expiresAt = running && running.expiresAt === null ? null : nextExpiry(running?.expiresAt ?? null, input.months, now);
    const set = {
      active: true,
      source: input.source,
      kind: input.kind,
      government: input.government,
      requestId: input.requestId,
      packageId: input.packageId,
      packageName: input.packageName,
      startedAt: running?.startedAt ?? now,
      expiresAt,
      ...(input.autoRenew ? { autoRenew: input.autoRenew } : {}),
    };
    if (!row) {
      try {
        await all.verifications.insertOne({ _id: new ObjectId(), userId, ...set, references: [reference] });
      } catch (error) {
        if (isDuplicateKey(error)) continue; // another request got there first: look again
        throw error;
      }
    } else {
      // The old end date is in the filter, so two payments at once are both counted.
      const result = await all.verifications.updateOne(
        { _id: row._id, active: row.active, expiresAt: row.expiresAt, references: { $ne: reference } },
        { $set: set, $push: { references: reference }, $unset: { endedAt: "", ...(input.autoRenew === null ? { autoRenew: "" } : {}) } }
      );
      if (!result.matchedCount) continue;
    }
    await syncBadge(all, userId);
    return expiresAt;
  }
  throw new Error("Could not update the verification: it kept changing");
}

export async function stopAutoRenew(userId: string): Promise<void> {
  const { verifications } = await verificationCollections();
  await verifications.updateOne({ userId }, { $unset: { autoRenew: "" } });
}

/** Takes the badge off everyone whose period is over. */
export async function endExpired(now: Date = new Date(), limit = 200): Promise<number> {
  const all = await verificationCollections();
  const due = await all.verifications.find({ active: true, expiresAt: { $ne: null, $lte: now } }).limit(limit).toArray();
  let ended = 0;
  for (const row of due) {
    // Someone may have paid since the list was read: only the same end date is ended.
    const result = await all.verifications.updateOne(
      { _id: row._id, active: true, expiresAt: row.expiresAt },
      { $set: { active: false, endedAt: now }, $unset: { autoRenew: "" } }
    );
    if (!result.modifiedCount) continue;
    await syncBadge(all, row.userId);
    await sendVerificationMail(row.userId, { kind: "ended", packageName: row.packageName, review: row.government === true });
    ended++;
  }
  return ended;
}

async function latestRequest({ requests }: VerificationCollections, userId: string) {
  return (
    (await requests.findOne({ userId, open: true })) ??
    (await requests.find({ userId }).sort({ createdAt: -1 }).limit(1).next())
  );
}

const reapplyDate = (request: RequestDoc | null): Date | null =>
  request?.status === "rejected" && request.reviewedAt ? new Date(request.reviewedAt.getTime() + REAPPLY_AFTER_MS) : null;

/**
 * A government approval is good for one period: whether this one has been used. Rows from before
 * that was written down are told apart by date.
 */
export const isSpent = (row: VerificationDoc | null, request: RequestDoc): boolean =>
  !!row && (row.requestId ? row.requestId.equals(request._id) : row.references.length > 0 && request.createdAt <= row.startedAt);

/** An admin turned the government label of a package on or off: everyone on it follows. */
export async function relabelPackage(packageId: ObjectId, government: boolean): Promise<void> {
  const all = await verificationCollections();
  await all.verifications.updateMany({ packageId }, { $set: { government } });
  for await (const row of all.verifications.find({ packageId, active: true }, { projection: { userId: 1 } })) {
    await syncBadge(all, row.userId);
  }
}

export async function getVerificationStatus(userId: string, now: Date = new Date()): Promise<VerificationStatus> {
  const all = await verificationCollections();
  const [user, row, request, packages] = await Promise.all([
    all.users.findOne({ _id: new ObjectId(userId) }, { projection: { verified: 1 } }),
    all.verifications.findOne({ userId }),
    latestRequest(all, userId),
    all.packages.find({ active: true }).sort({ price: 1, _id: 1 }).toArray(),
  ]);
  const [requested, currentPackage] = await Promise.all([
    request ? all.packages.findOne({ _id: request.packageId }) : null,
    row?.active && row.packageId ? all.packages.findOne({ _id: row.packageId }) : null,
  ]);
  const currentBadge = row?.active ? (await badgesOf([userId]))[userId] : undefined;
  const paymentsAvailable = isPaystackConfigured();
  const verified = user?.verified === true;
  const current = row?.active ? row : null;
  const reapplyAt = reapplyDate(request);
  const noEnd = current ? current.expiresAt === null : verified;
  const nameCheck = row?.approvedName && row.nameCheck;
  const spent = !!request && request.status === "approved" && requested?.government === true && isSpent(row, request);
  // A government badge goes on only after a new review, asked for shortly before it ends.
  const reviewed = current?.expiresAt && currentPackage?.government ? currentPackage : null;
  const reviewDue = !!reviewed && canRenew(current!.expiresAt, reviewed.months, now) && !nameCheck;
  const offered = reviewDue ? [reviewed] : packages;
  return {
    verified,
    paymentsAvailable,
    current: current && {
      packageName: current.packageName,
      badge: currentBadge ?? DEFAULT_BADGE,
      kind: current.kind,
      expiresAt: current.expiresAt?.toISOString() ?? null,
      reviewFrom: reviewed ? new Date(current.expiresAt!.getTime() - renewWindow(reviewed.months)).toISOString() : null,
      autoRenew: current.autoRenew
        ? {
            amount: current.autoRenew.amount,
            months: current.autoRenew.months,
            last4: current.autoRenew.card.last4,
            brand: current.autoRenew.card.brand,
          }
        : null,
    },
    request: request && {
      status: request.status,
      note: request.note ?? "",
      package: requested ? publicPackage(requested) : null,
      canReapplyAt: reapplyAt && reapplyAt > now ? reapplyAt.toISOString() : null,
    },
    nameCheck: nameCheck ? { status: nameCheck.status, note: nameCheck.note ?? "", approved: row.approvedName! } : null,
    canCheckout:
      request?.status === "approved" &&
      !nameCheck && // nobody pays for a badge that would not show
      requested !== null &&
      !spent &&
      !noEnd &&
      (!current || canRenew(current.expiresAt, requested.months, now)) &&
      (requested.price === 0 || paymentsAvailable),
    canApply: !noEnd && (!current || reviewDue) && (!request?.open || spent) && !(reapplyAt && reapplyAt > now),
    packages: offered.filter((p) => p.price === 0 || paymentsAvailable).map(publicPackage),
  };
}

export type Outcome = { ok: true } | { ok: false; status: number; message: string };
const refuse = (status: number, message: string): Outcome => ({ ok: false, status, message });

/** Someone asks to be verified. The caller has already checked the form against the package's kind. */
export async function applyForVerification(userId: string, pkg: PackageDoc, form: ApplicationInput): Promise<Outcome> {
  const all = await verificationCollections();
  const status = await getVerificationStatus(userId);
  if (!status.canApply) {
    if (status.verified) return refuse(409, "Your account is already verified.");
    if (status.request?.canReapplyAt) return refuse(409, "You can apply again 7 days after the last decision.");
    return refuse(409, "You already have an application.");
  }
  // Switched off, or not the one a running badge is reviewed for.
  if (!status.packages.some((p) => p._id === String(pkg._id))) return refuse(400, "Choose a package.");
  // The approval the last period came from has done its work.
  await all.requests.updateOne({ userId, status: "approved", open: true }, { $set: { status: "ended" }, $unset: { open: "" } });
  try {
    await all.requests.insertOne({
      _id: new ObjectId(),
      userId,
      packageId: pkg._id,
      kind: pkg.kind,
      ...form,
      status: "pending",
      open: true,
      createdAt: new Date(),
    });
  } catch (error) {
    if (isDuplicateKey(error)) return refuse(409, "You already have an application.");
    throw error;
  }
  return { ok: true };
}

/** Withdraws a waiting or approved application, as long as no badge depends on it. */
export async function cancelApplication(userId: string): Promise<Outcome> {
  const all = await verificationCollections();
  const waiting = await all.requests.findOne({ userId, status: "pending" });
  if (!waiting && (await all.verifications.findOne({ userId, active: true }))) {
    return refuse(409, "Your verification is running. You can choose another package when it ends.");
  }
  const result = await all.requests.updateOne({ userId, open: true }, { $set: { status: "cancelled" }, $unset: { open: "" } });
  if (!result.matchedCount) return refuse(404, "There is no application to cancel.");
  await all.verifications.updateOne({ userId, active: false }, { $unset: { nameCheck: "", approvedName: "" } });
  return { ok: true };
}

/**
 * An admin's decision. A free package starts at once; a paid one waits for the payment. `seen` is
 * the account's name as the admin saw it, so a rename while they were reading is not approved.
 */
export async function reviewApplication(
  id: ObjectId,
  adminId: string,
  approve: boolean,
  note: string,
  seen?: AccountNames
): Promise<Outcome & { userId?: string }> {
  const all = await verificationCollections();
  const request = await all.requests.findOne({ _id: id });
  const pkg = request && (await all.packages.findOne({ _id: request.packageId }));
  if (!request || !pkg) return refuse(404, "Application not found.");
  const names = await readNames(all, request.userId);
  if (approve && seen && (seen.name !== names.name || seen.username !== names.username)) {
    return refuse(409, "This person changed their name while you were reading. Check it once more.");
  }
  const reviewed = await all.requests.updateOne(
    { _id: id, status: "pending" },
    approve
      ? { $set: { status: "approved", note, reviewedBy: adminId, reviewedAt: new Date() } }
      : { $set: { status: "rejected", note, reviewedBy: adminId, reviewedAt: new Date() }, $unset: { open: "" } }
  );
  if (!reviewed.modifiedCount) return refuse(409, "This application was already decided or withdrawn.");
  if (!approve) {
    const running = await all.verifications.findOne({ userId: request.userId, active: true });
    await sendVerificationMail(request.userId, { kind: "rejected", note, until: running?.expiresAt ?? undefined });
  } else {
    await setOnRow(all, request.userId, { approvedName: names }, ["nameCheck"]);
    if (pkg.price === 0) await startFree(request, pkg);
    await settleNames(request.userId); // a rename since the name was read
    await sendVerificationMail(request.userId, { kind: "approved", paid: pkg.price > 0, packageName: pkg.name });
  }
  return { ok: true, userId: request.userId };
}

/** Starts or extends a free package for an approved person. */
export async function startFree(request: RequestDoc, pkg: PackageDoc): Promise<void> {
  const { verifications } = await verificationCollections();
  const row = await verifications.findOne({ userId: request.userId });
  // Named after the period it extends, so a double tap counts once.
  const from = row?.active ? (row.expiresAt?.getTime() ?? "open") : `after${row?.references.length ?? 0}`;
  await extendVerification({
    userId: request.userId,
    reference: `free-${request._id}-${from}`,
    source: "free",
    kind: request.kind,
    government: pkg.government === true,
    requestId: request._id,
    packageId: pkg._id,
    packageName: pkg.name,
    months: pkg.months,
    autoRenew: null,
  });
}
