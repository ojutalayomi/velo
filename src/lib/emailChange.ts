import { ObjectId } from "mongodb";

import { hashSecret, newSecret } from "@/lib/accountTokens";
import { emailChangedMail } from "@/lib/emailChangeMail";
import { EMAIL_CHANGE_HOLD_MS, EMAIL_CHANGE_TTL_MS } from "@/lib/emailChangeRules";
import { EMAIL_COLLATION, normalizeEmail } from "@/lib/emailRules";
import { MongoDBClient } from "@/lib/mongodb";
import { SITE_SETTINGS_ID } from "@/lib/readOnly";
import { revokeUserSessions } from "@/lib/sessions";

/*
 * Changing the address on an account, in three steps. A request is a row in `Email_Changes` (one per
 * account; a new request replaces the old one) with the new address and the hashes of the secrets:
 *   1. "unconfirmed": a link went to the NEW address (valid 1 hour); a cancel link went to the OLD one.
 *   2. "held": the new address confirmed. The change waits 24 hours (`applyAt`) and the old address
 *      was told, with a cancel link. Cancelling works any time before step 3.
 *   3. applied: the account gets the new address, every session ends, the old address is told.
 * Nothing on the account changes before step 3. Never kept on the `Users` document, which is read in many places.
 *
 * Step 3 has no built-in timer: a scheduler may call `applyAllDueEmailChanges` (the cron route), and `applyDueEmailChanges` runs when someone signs in or asks for a
 * password reset with either address, and when the owner opens the settings page.
 */

type ChangeDoc = {
  _id: string; // the account
  newEmail: string;
  status: "unconfirmed" | "held";
  confirmHash?: string;
  cancelHashes: string[];
  requestedAt: number;
  expiresAt: number; // of the confirm link
  applyAt?: number;
  oldEmail?: string;
  oldEmailKey?: string; // normalized, so a sign-in can find the row
};

async function changes() {
  const db = await new MongoDBClient().init();
  return (await db.getDb()).collection<ChangeDoc>("Email_Changes");
}

/** Whether an admin allows address changes. On unless switched off; unreadable means off. */
export async function isEmailChangeAllowed(): Promise<boolean> {
  try {
    const db = await new MongoDBClient().init();
    const doc = await (await db.getDb()).collection("Site_Settings").findOne({ _id: SITE_SETTINGS_ID as never });
    return doc?.allowEmailChange !== false;
  } catch (error) {
    console.error("Could not read the email change setting:", error);
    return false;
  }
}

/** Is this address on any account, whatever its case? */
export async function emailInUse(email: string): Promise<{ firstname?: string; lastname?: string } | null> {
  const db = await new MongoDBClient().init();
  return db.users().findOne({ email }, { collation: EMAIL_COLLATION, projection: { firstname: 1, lastname: 1 } });
}

/** Starts (or replaces) the account's pending change. The secrets are returned once, to be emailed. */
export async function startEmailChange(
  userId: string,
  newEmail: string,
  now: number = Date.now()
): Promise<{ confirmSecret: string; cancelSecret: string; expiresAt: number }> {
  const confirmSecret = newSecret();
  const cancelSecret = newSecret();
  const expiresAt = now + EMAIL_CHANGE_TTL_MS;
  await (await changes()).updateOne(
    { _id: userId },
    {
      $set: {
        newEmail,
        status: "unconfirmed",
        confirmHash: hashSecret(confirmSecret),
        cancelHashes: [hashSecret(cancelSecret)],
        requestedAt: now,
        expiresAt,
      },
      $unset: { applyAt: "", oldEmail: "", oldEmailKey: "" },
    },
    { upsert: true }
  );
  return { confirmSecret, cancelSecret, expiresAt };
}

export type PendingChange = { newEmail: string; held: boolean; expiresAt?: number; applyAt?: number };

/** What the account has waiting: a link to open (until `expiresAt`) or a change on hold (until `applyAt`). */
export async function pendingEmailChange(userId: string, now: number = Date.now()): Promise<PendingChange | null> {
  const doc = await (await changes()).findOne({ _id: userId });
  if (!doc) return null;
  if (doc.status === "held") return { newEmail: doc.newEmail, held: true, applyAt: doc.applyAt };
  return doc.expiresAt > now ? { newEmail: doc.newEmail, held: false, expiresAt: doc.expiresAt } : null;
}

/** The signed-in owner withdrawing their own request, at any step. */
export async function dropPendingEmailChange(userId: string): Promise<void> {
  await (await changes()).deleteOne({ _id: userId });
}

export type ConfirmResult =
  | {
      ok: true;
      userId: string;
      oldEmail: string;
      newEmail: string;
      applyAt: number;
      cancelSecret: string; // a fresh cancel link for the old address
      firstname?: string;
      lastname?: string;
    }
  | { ok: false; reason: "invalid" | "disabled" | "taken" };

/**
 * The new address confirming. Spending the link is one atomic step, so it works once. This does not
 * change the account: it starts the hold.
 */
export async function confirmEmailChange(secret: string, now: number = Date.now()): Promise<ConfirmResult> {
  if (!(await isEmailChangeAllowed())) return { ok: false, reason: "disabled" };

  const col = await changes();
  const filter = { confirmHash: hashSecret(secret), status: "unconfirmed" as const, expiresAt: { $gt: now } };
  const row = await col.findOne(filter);
  if (!row || !ObjectId.isValid(row._id)) return { ok: false, reason: "invalid" };

  const db = await new MongoDBClient().init();
  const user = await db.users().findOne({ _id: new ObjectId(row._id) });
  if (!user) return { ok: false, reason: "invalid" };
  if (await emailInUse(row.newEmail)) {
    await col.deleteOne({ _id: row._id });
    return { ok: false, reason: "taken" };
  }

  const cancelSecret = newSecret();
  const applyAt = now + EMAIL_CHANGE_HOLD_MS;
  const claimed = await col.findOneAndUpdate(filter, {
    $set: { status: "held", applyAt, oldEmail: user.email, oldEmailKey: normalizeEmail(user.email) },
    $unset: { confirmHash: "" },
    $push: { cancelHashes: hashSecret(cancelSecret) },
  });
  if (!claimed) return { ok: false, reason: "invalid" };

  return { ok: true, userId: row._id, oldEmail: user.email, newEmail: row.newEmail, applyAt, cancelSecret, firstname: user.firstname, lastname: user.lastname };
}

/** The old address saying "not me". Works at either step, until the change is applied. */
export async function cancelEmailChange(secret: string): Promise<{ ok: boolean; userId?: string }> {
  const claimed = await (await changes()).findOneAndDelete({ cancelHashes: hashSecret(secret) });
  return claimed ? { ok: true, userId: claimed._id } : { ok: false };
}

/** Applies one change whose hold is over. Once only: the row is claimed before anything is written. */
async function applyRow(row: ChangeDoc, now: number): Promise<boolean> {
  if (!(await isEmailChangeAllowed())) return false; // an admin turned changes off: it waits
  const claimed = await (await changes()).findOneAndDelete({ _id: row._id, status: "held", applyAt: { $lte: now } });
  if (!claimed || !ObjectId.isValid(claimed._id)) return false;

  const db = await new MongoDBClient().init();
  const users = db.users();
  const _id = new ObjectId(claimed._id);
  const user = await users.findOne({ _id });
  if (!user) return false;
  const { email: oldEmail, firstname, lastname } = user;

  // Taken in the meantime (a sign-up with that address): the request is dropped.
  if (await emailInUse(claimed.newEmail)) return false;
  try {
    await users.updateOne(
      { _id },
      {
        $set: { email: claimed.newEmail, isEmailConfirmed: true, email_changed_time: new Date(now).toISOString() },
        $unset: { confirmationToken: "", signupNonceHash: "" },
      }
    );
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) return false; // the unique index caught a race
    throw error;
  }

  // The address is how they sign in, so every device signs in again with the new one.
  await revokeUserSessions(claimed._id);
  const base = (process.env.NEXT_PUBLIC_BASE_URL || "https://oyagist.app").replace(/\/+$/, "");
  await emailChangedMail(oldEmail, { firstname, lastname }, claimed.newEmail, `${base}/help-support`, new Date(now)).catch((error) =>
    console.error("Failed to send the email-changed notice:", error)
  );
  return true;
}

/**
 * Applies a change whose 24 hours are over, if this address (old or new) or this account has one.
 * Called before a sign-in or password reset looks an address up, and when the owner opens settings.
 * Never throws: a problem here must not stop anyone signing in.
 */
export async function applyDueEmailChanges(who: { email?: string; userId?: string }, now: number = Date.now()): Promise<void> {
  try {
    const key = who.email ? normalizeEmail(who.email) : "";
    const any: Record<string, unknown>[] = [];
    if (key) any.push({ newEmail: key }, { oldEmailKey: key });
    if (who.userId) any.push({ _id: who.userId });
    if (any.length === 0) return;
    const row = await (await changes()).findOne({ status: "held", applyAt: { $lte: now }, $or: any });
    if (row) await applyRow(row, now);
  } catch (error) {
    console.error("Could not apply an email change:", error);
  }
}

/**
 * Applies every change whose hold is over (the scheduled sweep). A batch at a time, so one run stays
 * short; the next run takes the rest. A row that cannot be applied does not stop the others.
 */
export async function applyAllDueEmailChanges(
  now: number = Date.now(),
  limit: number = 100
): Promise<{ due: number; applied: number; failed: number }> {
  const rows = await (await changes()).find({ status: "held", applyAt: { $lte: now } }).limit(limit).toArray();
  let applied = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      if (await applyRow(row, now)) applied++;
    } catch (error) {
      failed++;
      console.error("Could not apply an email change:", error);
    }
  }
  return { due: rows.length, applied, failed };
}
