import { createHash } from "node:crypto";

import { hashSecret } from "@/lib/accountTokens";
import { MongoDBClient } from "@/lib/mongodb";
import {
  cleanCode,
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  looksLikeTotp,
  normalizeRecoveryCode,
  verifyTotp,
} from "@/lib/totp";

/*
 * Two-factor sign-in state, one document per user in `Two_Factor` (never in `User_Settings`, which a
 * signed-in client can write). A document that is not `enabled` is a setup in progress.
 *
 * Nothing here swallows a database error: a sign-in that cannot tell whether the account needs a
 * second step must fail, not skip it.
 */
type TwoFactorDoc = {
  _id: string; // the user id
  /** The TOTP secret, AES-GCM encrypted with a key derived from JWT_SECRET. */
  secret: string;
  enabled: boolean;
  createdAt: string;
  enabledAt?: string;
  /** The last time step a code was accepted for: a code works once. */
  lastStep?: number;
  /** SHA-256 of each unused recovery code. */
  recovery?: string[];
};

const collection = async () => (await (await new MongoDBClient().init()).getDb()).collection<TwoFactorDoc>("Two_Factor");

function key(): Buffer {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("Two-factor sign-in requires a server secret");
  return createHash("sha256").update(`two-factor:${secret}`).digest();
}

export const ISSUER = "OyaGist";

export async function isTwoFactorEnabled(userId: string): Promise<boolean> {
  const doc = await (await collection()).findOne({ _id: userId }, { projection: { enabled: 1 } });
  return doc?.enabled === true;
}

export async function getTwoFactorStatus(userId: string): Promise<{ enabled: boolean; recoveryLeft: number }> {
  const doc = await (await collection()).findOne({ _id: userId }, { projection: { enabled: 1, recovery: 1 } });
  return { enabled: doc?.enabled === true, recoveryLeft: doc?.enabled ? (doc.recovery?.length ?? 0) : 0 };
}

/** Starts (or restarts) setup with a fresh secret. Refused while two-factor is already on. */
export async function beginSetup(userId: string): Promise<{ secret: string } | { error: "already_enabled" }> {
  const docs = await collection();
  const secret = generateTotpSecret();
  const result = await docs.updateOne(
    { _id: userId, enabled: { $ne: true } },
    { $set: { secret: encryptSecret(secret, key()), enabled: false, createdAt: new Date().toISOString() }, $unset: { lastStep: "", recovery: "" } },
    { upsert: true }
  ).catch((error: { code?: number }) => {
    // The upsert collides with the existing document when it is already enabled.
    if (error?.code === 11000) return null;
    throw error;
  });
  return result ? { secret } : { error: "already_enabled" };
}

const hashed = (codes: string[]) => codes.map((code) => hashSecret(code));

/** Checks the first code from the app, switches two-factor on, and returns the recovery codes (shown once). */
export async function confirmSetup(userId: string, code: unknown, now = Date.now()): Promise<{ recoveryCodes: string[] } | null> {
  const docs = await collection();
  const doc = await docs.findOne({ _id: userId, enabled: false });
  if (!doc) return null;
  const step = verifyTotp(decryptSecret(doc.secret, key()), cleanCode(code), { now });
  if (step === null) return null;
  const recoveryCodes = generateRecoveryCodes();
  const result = await docs.updateOne(
    { _id: userId, enabled: false },
    { $set: { enabled: true, enabledAt: new Date().toISOString(), lastStep: step, recovery: hashed(recoveryCodes) } }
  );
  return result.modifiedCount === 1 ? { recoveryCodes } : null;
}

export type SecondFactorResult = { ok: false } | { ok: true; method: "totp" | "recovery"; recoveryLeft: number };

/**
 * Checks a sign-in code (6 digits from the app) or a recovery code. Either is spent by the check:
 * the app code's time step cannot be used again, a recovery code is removed. Both updates are
 * conditional, so two requests racing with the same code cannot both pass.
 */
export async function verifySecondFactor(userId: string, input: unknown, now = Date.now()): Promise<SecondFactorResult> {
  const docs = await collection();
  const doc = await docs.findOne({ _id: userId, enabled: true });
  if (!doc) return { ok: false };

  if (looksLikeTotp(input)) {
    const step = verifyTotp(decryptSecret(doc.secret, key()), cleanCode(input), { now, lastStep: doc.lastStep ?? -1 });
    if (step === null) return { ok: false };
    const claimed = await docs.updateOne(
      { _id: userId, enabled: true, $or: [{ lastStep: { $exists: false } }, { lastStep: { $lt: step } }] },
      { $set: { lastStep: step } }
    );
    return claimed.modifiedCount === 1 ? { ok: true, method: "totp", recoveryLeft: doc.recovery?.length ?? 0 } : { ok: false };
  }

  const recovery = normalizeRecoveryCode(input);
  if (!recovery) return { ok: false };
  const hash = hashSecret(recovery);
  const spent = await docs.updateOne({ _id: userId, enabled: true, recovery: hash }, { $pull: { recovery: hash } });
  return spent.modifiedCount === 1
    ? { ok: true, method: "recovery", recoveryLeft: Math.max(0, (doc.recovery?.length ?? 1) - 1) }
    : { ok: false };
}

/** Replaces every recovery code with a new set. The caller has already checked a second factor. */
export async function regenerateRecoveryCodes(userId: string): Promise<string[] | null> {
  const recoveryCodes = generateRecoveryCodes();
  const result = await (await collection()).updateOne({ _id: userId, enabled: true }, { $set: { recovery: hashed(recoveryCodes) } });
  return result.matchedCount === 1 ? recoveryCodes : null;
}

export async function disableTwoFactor(userId: string): Promise<void> {
  await (await collection()).deleteOne({ _id: userId });
}

/** The secret and link for the setup screen (only while setup is in progress). */
export async function pendingSecret(userId: string): Promise<string | null> {
  const doc = await (await collection()).findOne({ _id: userId, enabled: false });
  return doc ? decryptSecret(doc.secret, key()) : null;
}
