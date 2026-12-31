import { createHash, randomInt } from "node:crypto";
import { ObjectId } from "mongodb";

import { hashSecret, newSecret, secretMatches } from "@/lib/accountTokens";
import { accountDeletedMail } from "@/lib/accountDeletionMail";
import { deletionBlocker, DELETION_CODE_TTL_MS, DELETION_HOLD_MS } from "@/lib/accountDeletionRules";
import { eraseAccount } from "@/lib/accountErase";
import { MongoDBClient } from "@/lib/mongodb";

/*
 * Deleting an account. The owner proves it is them and the account is put on a 14 day hold: one row
 * in `Account_Deletions`, nothing on the account changes. They can keep it from settings or from the link in the
 * email. When the hold ends the hourly sweep erases it (`accountErase.ts`) and removes the row.
 *
 *   waiting  -> the hold; `deleteAt` says until when
 *   deleting -> being erased; can't be stopped any more. A run that died is picked up again later.
 */
type DeletionDoc = {
  _id: string; // the account
  status: "waiting" | "deleting";
  requestedAt: Date;
  deleteAt: Date;
  keepHash: string;
  startedAt?: Date;
};
/** Emailed codes, for accounts without a password. Apart from the request, which they come before. */
type CodeDoc = { _id: string; codeHash: string; expiresAt: Date };

/** An erase that has not finished by now has died. */
const RETRY_AFTER_MS = 30 * 60 * 1000;

async function open() {
  const db = await (await new MongoDBClient().init()).getDb();
  return { requests: db.collection<DeletionDoc>("Account_Deletions"), codes: db.collection<CodeDoc>("Account_Deletion_Codes") };
}

/** Six digits have few values, so the hash is salted with the account and a server secret. */
const codeHash = (userId: string, code: string) =>
  createHash("sha256").update(`delete-account:${userId}:${code}:${process.env.JWT_SECRET ?? ""}`).digest("hex");

export async function createDeletionCode(userId: string, now = Date.now()): Promise<string> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await (await open()).codes.updateOne(
    { _id: userId },
    { $set: { codeHash: codeHash(userId, code), expiresAt: new Date(now + DELETION_CODE_TTL_MS) } },
    { upsert: true }
  );
  return code;
}

/** Checks an emailed code and spends it. */
export async function spendDeletionCode(userId: string, code: unknown, now = Date.now()): Promise<boolean> {
  const digits = typeof code === "string" ? code.replace(/\s/g, "") : "";
  if (!/^\d{6}$/.test(digits)) return false;
  const { deletedCount } = await (await open()).codes.deleteOne({
    _id: userId,
    codeHash: codeHash(userId, digits),
    expiresAt: { $gt: new Date(now) },
  });
  return deletedCount === 1;
}

/** When the account goes, or null when nobody asked. */
export async function pendingDeletion(userId: string): Promise<Date | null> {
  return (await (await open()).requests.findOne({ _id: userId }))?.deleteAt ?? null;
}

/** Starts the hold. Null when one is already running: asking again must not move the date. */
export async function requestDeletion(userId: string, now = Date.now()): Promise<{ deleteAt: Date; keepSecret: string } | null> {
  const keepSecret = newSecret();
  const deleteAt = new Date(now + DELETION_HOLD_MS);
  try {
    await (await open()).requests.insertOne({
      _id: userId,
      status: "waiting",
      requestedAt: new Date(now),
      deleteAt,
      keepHash: hashSecret(keepSecret),
    });
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) return null;
    throw error;
  }
  return { deleteAt, keepSecret };
}

/** The signed-in owner keeping the account. */
export async function keepAccount(userId: string): Promise<boolean> {
  return (await (await open()).requests.deleteOne({ _id: userId, status: "waiting" })).deletedCount === 1;
}

/** The same, from the link in the email. */
export async function keepAccountByLink(secret: string): Promise<boolean> {
  const { requests } = await open();
  const row = await requests.findOne({ keepHash: hashSecret(secret), status: "waiting" });
  if (!row || !secretMatches(secret, row.keepHash)) return false;
  return keepAccount(row._id);
}

/** Erases the accounts whose hold is over, a few at a time. One that fails is tried again on a later run. */
export async function sweepAccountDeletions(now = new Date(), limit = 3): Promise<{ deleted: number; failed: number }> {
  const { requests, codes } = await open();
  await codes.deleteMany({ expiresAt: { $lte: now } });
  const due = {
    $or: [
      { status: "waiting" as const, deleteAt: { $lte: now } },
      { status: "deleting" as const, startedAt: { $lte: new Date(now.getTime() - RETRY_AFTER_MS) } },
    ],
  };
  let deleted = 0;
  let failed = 0;
  for (const { _id: userId } of await requests.find(due, { projection: { _id: 1 } }).sort({ deleteAt: 1 }).limit(limit).toArray()) {
    // Claimed first, so two runs never work on the same account and "keep" no longer applies.
    const claimed = await requests.findOneAndUpdate({ _id: userId, ...due }, { $set: { status: "deleting", startedAt: now } });
    if (!claimed) continue;
    try {
      const db = await new MongoDBClient().init();
      const user = ObjectId.isValid(userId) ? await db.users().findOne({ _id: new ObjectId(userId) }) : null;
      if (user && deletionBlocker(user)) {
        await requests.deleteOne({ _id: userId }); // made an admin since: the request no longer stands
        continue;
      }
      await eraseAccount(db, userId);
      await requests.deleteOne({ _id: userId });
      deleted++;
      if (user?.email) {
        await accountDeletedMail(user.email, user).catch((error) => console.error("Could not send the account-deleted email:", error));
      }
    } catch (error) {
      failed++;
      console.error(`Could not delete account ${userId}; it will be tried again:`, error);
    }
  }
  return { deleted, failed };
}
