import { MongoServerError, ObjectId, type Collection, type Db } from "mongodb";

import { MongoDBClient } from "@/lib/mongodb";
import { isPaystackConfigured, type SavedCard } from "@/lib/paystack";
import { sendVerificationMail } from "@/lib/verificationMail";
import {
  canRenew,
  nextExpiry,
  REAPPLY_AFTER_MS,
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
 */
export type PackageDoc = PackageInput & { _id: ObjectId; createdAt: Date; updatedAt: Date };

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
});

/** Makes the badge match the person's row. */
async function syncBadge({ verifications, users }: VerificationCollections, userId: string) {
  const row = await verifications.findOne({ userId });
  if (!row || !ObjectId.isValid(userId)) return;
  await users.updateOne(
    { _id: new ObjectId(userId) },
    row.active
      ? { $set: { verified: true, verifiedKind: row.kind } }
      : { $set: { verified: false }, $unset: { verifiedKind: "" } }
  );
}

/** An admin verifies someone by hand, with no end date. */
export async function grantByAdmin(userId: string): Promise<void> {
  const all = await verificationCollections();
  await all.verifications.updateOne(
    { userId },
    {
      $set: { active: true, source: "admin", kind: "individual", packageName: "Verified by OyaGist", startedAt: new Date(), expiresAt: null },
      $setOnInsert: { references: [] },
      $unset: { autoRenew: "", endedAt: "", packageId: "" },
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
      $setOnInsert: { source: "admin", kind: "individual", packageName: "Verified by OyaGist", startedAt: new Date(), expiresAt: null, references: [] },
      $unset: { autoRenew: "" },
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
    await sendVerificationMail(row.userId, { kind: "ended", packageName: row.packageName });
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

export async function getVerificationStatus(userId: string, now: Date = new Date()): Promise<VerificationStatus> {
  const all = await verificationCollections();
  const [user, row, request, packages] = await Promise.all([
    all.users.findOne({ _id: new ObjectId(userId) }, { projection: { verified: 1 } }),
    all.verifications.findOne({ userId }),
    latestRequest(all, userId),
    all.packages.find({ active: true }).sort({ price: 1, _id: 1 }).toArray(),
  ]);
  const requested = request ? await all.packages.findOne({ _id: request.packageId }) : null;
  const paymentsAvailable = isPaystackConfigured();
  const verified = user?.verified === true;
  const current = row?.active ? row : null;
  const reapplyAt = reapplyDate(request);
  const noEnd = verified && (!current || current.expiresAt === null);
  return {
    verified,
    paymentsAvailable,
    current: current && {
      packageName: current.packageName,
      kind: current.kind,
      expiresAt: current.expiresAt?.toISOString() ?? null,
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
    canCheckout:
      request?.status === "approved" &&
      requested !== null &&
      !noEnd &&
      (!current || canRenew(current.expiresAt, requested.months, now)) &&
      (requested.price === 0 || paymentsAvailable),
    canApply: !noEnd && !current && !request?.open && !(reapplyAt && reapplyAt > now),
    packages: packages.filter((p) => p.price === 0 || paymentsAvailable).map(publicPackage),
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
  if (await all.verifications.findOne({ userId, active: true })) {
    return refuse(409, "Your verification is running. You can choose another package when it ends.");
  }
  const result = await all.requests.updateOne({ userId, open: true }, { $set: { status: "cancelled" }, $unset: { open: "" } });
  return result.matchedCount ? { ok: true } : refuse(404, "There is no application to cancel.");
}

/** An admin's decision. A free package starts at once; a paid one waits for the payment. */
export async function reviewApplication(
  id: ObjectId,
  adminId: string,
  approve: boolean,
  note: string
): Promise<Outcome & { userId?: string }> {
  const all = await verificationCollections();
  const request = await all.requests.findOne({ _id: id });
  const pkg = request && (await all.packages.findOne({ _id: request.packageId }));
  if (!request || !pkg) return refuse(404, "Application not found.");
  const reviewed = await all.requests.updateOne(
    { _id: id, status: "pending" },
    approve
      ? { $set: { status: "approved", note, reviewedBy: adminId, reviewedAt: new Date() } }
      : { $set: { status: "rejected", note, reviewedBy: adminId, reviewedAt: new Date() }, $unset: { open: "" } }
  );
  if (!reviewed.modifiedCount) return refuse(409, "This application was already decided or withdrawn.");
  if (!approve) {
    await sendVerificationMail(request.userId, { kind: "rejected", note });
  } else {
    if (pkg.price === 0) await startFree(request, pkg);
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
    packageId: pkg._id,
    packageName: pkg.name,
    months: pkg.months,
    autoRenew: null,
  });
}
