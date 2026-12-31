import { randomUUID } from "node:crypto";

import { ObjectId } from "mongodb";

import { chargeSavedCard, lookUpPayment, startPayment } from "@/lib/paystack";
import {
  endExpired,
  extendVerification,
  getVerificationStatus,
  isDuplicateKey,
  isSpent,
  startFree,
  stopAutoRenew,
  verificationCollections,
  type AutoRenew,
  type PaymentDoc,
  type VerificationDoc,
} from "@/lib/verification";
import { sendVerificationMail } from "@/lib/verificationMail";
import {
  AUTO_RENEW_ATTEMPTS,
  AUTO_RENEW_RETRY_MS,
  AUTO_RENEW_WINDOW_MS,
  reminderDue,
  renewWindow,
  VERIFICATION_CURRENCY,
} from "@/lib/verificationRules";

const cardLabel = (card: { brand: string; last4: string }) => `${card.brand || "your card"} ending ${card.last4}`;

/** After this long, a charge Paystack has never heard of did not reach them. */
const LOST_AFTER_MS = 10 * 60 * 1000;

export type CheckoutResult =
  | { ok: true; url: string | null }
  | { ok: false; status: number; message: string };

/** Starts or extends the approved package: free at once, otherwise returns Paystack's payment page. */
export async function checkout(userId: string, autoRenew: boolean, callbackUrl: string): Promise<CheckoutResult> {
  const all = await verificationCollections();
  const [status, request, user] = await Promise.all([
    getVerificationStatus(userId),
    all.requests.findOne({ userId, status: "approved" }),
    all.users.findOne({ _id: new ObjectId(userId) }, { projection: { email: 1 } }),
  ]);
  const pkg = request && (await all.packages.findOne({ _id: request.packageId }));
  if (!request || !pkg) return { ok: false, status: 409, message: "Your application has not been approved yet." };
  if (status.nameCheck) return { ok: false, status: 409, message: "Your new name has to be approved first." };
  if (!status.canCheckout) {
    return pkg.price > 0 && !status.paymentsAvailable
      ? { ok: false, status: 503, message: "Payments aren't available right now. Try again later." }
      : { ok: false, status: 409, message: "It's too early to renew." };
  }
  if (pkg.price === 0) {
    await startFree(request, pkg);
    return { ok: true, url: null };
  }
  if (pkg.months === null || !user?.email) return { ok: false, status: 409, message: "This package can't be paid for right now." };

  const mayRenew = autoRenew && !pkg.government; // a review comes before each period
  const reference = `verify-${randomUUID()}`;
  await all.payments.insertOne({
    _id: new ObjectId(),
    reference,
    userId,
    requestId: request._id,
    packageId: pkg._id,
    packageName: pkg.name,
    amount: pkg.price,
    currency: VERIFICATION_CURRENCY,
    months: pkg.months,
    autoRenew: mayRenew,
    automatic: false,
    status: "open",
    createdAt: new Date(),
  });
  const url = await startPayment({
    email: String(user.email),
    amount: pkg.price,
    currency: VERIFICATION_CURRENCY,
    reference,
    callbackUrl,
    cardOnly: mayRenew,
  });
  return { ok: true, url };
}

export type Settled = "paid" | "failed" | "open" | "unknown";

/**
 * Asks Paystack what happened to one of our payments and acts on the answer. The return page, the
 * webhook and the sweep all come through here, in any order and as often as they like: a payment
 * counts once. `ownerId` limits it to that person's payments.
 */
export async function settlePayment(reference: string, ownerId?: string, now: Date = new Date()): Promise<Settled> {
  const all = await verificationCollections();
  const payment = await all.payments.findOne({ reference, ...(ownerId ? { userId: ownerId } : {}) });
  if (!payment) return "unknown";
  if (payment.status === "paid") return "paid";

  const found = await lookUpPayment(reference);
  if (found.status === "failed") {
    // Not final: the same payment page lets a person try another card, and that one may succeed.
    await all.payments.updateOne({ _id: payment._id, status: "open" }, { $set: { status: "failed" } });
    return "failed";
  }
  if (found.status !== "success") return found.status;
  if (found.amount < payment.amount || found.currency !== payment.currency) {
    console.error(`Verification payment ${reference} does not match what was asked for`);
    await all.payments.updateOne({ _id: payment._id }, { $set: { status: "failed", needsRefund: true } });
    return "failed";
  }

  const request = await all.requests.findOne({ _id: payment.requestId });
  const pkg = request && (await all.packages.findOne({ _id: request.packageId }));
  const row = request && (await all.verifications.findOne({ userId: payment.userId }));
  // Withdrawn, or paid twice for a government approval, which is good for one period.
  const used = !!request && !!pkg?.government && isSpent(row, request) && !row?.references.includes(reference);
  if (request?.status !== "approved" || used) {
    await all.payments.updateOne({ _id: payment._id }, { $set: { status: "paid", paidAt: now, needsRefund: true } });
    return "paid";
  }

  const agreed: AutoRenew | null =
    payment.autoRenew && found.card ? { amount: payment.amount, months: payment.months, card: found.card } : null;
  const expiresAt = await extendVerification(
    {
      userId: payment.userId,
      reference,
      source: "paid",
      kind: request.kind,
      government: pkg?.government === true,
      requestId: request._id,
      packageId: payment.packageId,
      packageName: payment.packageName,
      months: payment.months,
      // An automatic charge keeps the arrangement as it stands now: it may have been turned off meanwhile.
      autoRenew: payment.automatic ? undefined : agreed,
    },
    now
  );
  // Marked last: if anything above fails, the next webhook or sweep tries again.
  const marked = await all.payments.updateOne(
    { _id: payment._id, status: { $ne: "paid" } },
    { $set: { status: "paid", paidAt: now }, $unset: { needsRefund: "" } }
  );
  if (marked.modifiedCount) {
    await sendVerificationMail(payment.userId, {
      kind: "paid",
      amount: payment.amount,
      packageName: payment.packageName,
      expiresAt,
      card: agreed ? cardLabel(agreed.card) : undefined,
    });
  }
  return "paid";
}

/** Renews one person automatically, if they agreed to it and nothing about the deal has changed. */
async function renewOne(row: VerificationDoc & { autoRenew: AutoRenew; expiresAt: Date }, now: Date): Promise<boolean> {
  const all = await verificationCollections();
  const [request, user] = await Promise.all([
    all.requests.findOne({ userId: row.userId, status: "approved" }),
    all.users.findOne({ _id: new ObjectId(row.userId) }, { projection: { suspended: 1 } }),
  ]);
  if (!request || !user || user.suspended) return false;
  const pkg = await all.packages.findOne({ _id: request.packageId });
  // Only what was agreed to is charged: never more money, and never for another length of time.
  if (!pkg || pkg.government || pkg.price > row.autoRenew.amount || pkg.months !== row.autoRenew.months) {
    await stopAutoRenew(row.userId);
    await sendVerificationMail(row.userId, { kind: "terms_changed", packageName: row.packageName, expiresAt: row.expiresAt });
    return false;
  }
  if (pkg.price === 0) {
    await startFree(request, pkg);
    return true;
  }

  // The reference is fixed by the period and the try, so two sweeps can't both charge for it.
  for (let attempt = 1; attempt <= AUTO_RENEW_ATTEMPTS; attempt++) {
    const reference = `renew-${row.userId}-${row.expiresAt.getTime()}-${attempt}`;
    const earlier = await all.payments.findOne({ reference });
    if (earlier) {
      const outcome = earlier.status === "open" ? await settlePayment(reference, undefined, now) : earlier.status;
      if (outcome === "paid") return true;
      const age = now.getTime() - earlier.createdAt.getTime();
      // Never charge again while the last try may still go through.
      if (outcome === "open" || (outcome === "unknown" && age < LOST_AFTER_MS)) return false;
      if (outcome === "unknown") await all.payments.updateOne({ reference, status: "open" }, { $set: { status: "failed" } });
      if (age < AUTO_RENEW_RETRY_MS) return false;
      continue;
    }

    const payment: PaymentDoc = {
      _id: new ObjectId(),
      reference,
      userId: row.userId,
      requestId: request._id,
      packageId: pkg._id,
      packageName: pkg.name,
      amount: pkg.price,
      currency: VERIFICATION_CURRENCY,
      months: row.autoRenew.months,
      autoRenew: true,
      automatic: true,
      status: "open",
      createdAt: now,
    };
    try {
      await all.payments.insertOne(payment);
    } catch (error) {
      if (isDuplicateKey(error)) return false; // another sweep is on it
      throw error;
    }
    await chargeSavedCard({ card: row.autoRenew.card, amount: pkg.price, currency: VERIFICATION_CURRENCY, reference });
    const outcome = await settlePayment(reference, undefined, now);
    if (outcome === "failed" && attempt === 1) {
      await sendVerificationMail(row.userId, { kind: "renewal_failed", packageName: row.packageName, expiresAt: row.expiresAt });
    }
    return outcome === "paid";
  }
  return false;
}

async function renewDue(now: Date): Promise<number> {
  const { verifications } = await verificationCollections();
  const due = await verifications
    // No charge while a new name waits for an admin: the badge does not show.
    .find({ active: true, nameCheck: { $exists: false }, autoRenew: { $exists: true }, expiresAt: { $ne: null, $lte: new Date(now.getTime() + AUTO_RENEW_WINDOW_MS) } })
    .sort({ expiresAt: 1 })
    .limit(50)
    .toArray();
  let renewed = 0;
  for (const row of due) {
    try {
      if (await renewOne(row as Parameters<typeof renewOne>[0], now)) renewed++;
    } catch (error) {
      // One person's card or a slow Paystack must not hold up everyone else. The next sweep looks again.
      console.error("Automatic verification renewal failed:", error);
    }
  }
  return renewed;
}

async function remind(now: Date): Promise<number> {
  const { verifications, packages } = await verificationCollections();
  const inDays = (days: number) => new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
  const rows = await verifications.find({ active: true, nameCheck: { $exists: false }, $or: [{ expiresAt: { $gt: now, $lte: inDays(7) } }, { government: true, expiresAt: { $gt: now, $lte: inDays(30) } }] }).limit(500).toArray();
  let sent = 0;
  for (const row of rows) {
    const expiresAt = row.expiresAt as Date;
    let due: number | null = reminderDue(expiresAt, now);
    if (due === null && row.packageId) {
      // A review takes time, so it is announced as soon as it can be asked for.
      const pkg = await packages.findOne({ _id: row.packageId });
      if (expiresAt.getTime() - now.getTime() <= renewWindow(pkg?.months ?? null)) due = 30;
    }
    // With automatic renewal one notice is enough; the last day is when the charge happens.
    if (due === null || (due === 1 && row.autoRenew)) continue;
    const key = `${expiresAt.getTime()}:${due}`;
    const claimed = await verifications.updateOne({ _id: row._id, reminded: { $ne: key } }, { $push: { reminded: { $each: [key], $slice: -10 } } });
    if (!claimed.modifiedCount) continue;
    await sendVerificationMail(row.userId, {
      kind: "ending",
      packageName: row.packageName,
      expiresAt,
      review: row.government === true,
      autoRenew: row.autoRenew && { amount: row.autoRenew.amount, card: cardLabel(row.autoRenew.card) },
    });
    sent++;
  }
  return sent;
}

/** The hourly job: renew, then end what is over, then remind. Safe to run as often as wanted. */
export async function sweepVerifications(now: Date = new Date()): Promise<{ renewed: number; ended: number; reminded: number }> {
  const renewed = await renewDue(now);
  const ended = await endExpired(now);
  const reminded = await remind(now);
  return { renewed, ended, reminded };
}
