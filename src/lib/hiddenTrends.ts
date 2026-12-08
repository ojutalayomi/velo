import type { Collection } from "mongodb";

import { MongoDBClient } from "@/lib/mongodb";
import { createRefreshCache } from "@/lib/refreshCache";
import type { Trend } from "@/lib/trends";
import { topicKey } from "@/lib/trendTopics";
import type { HiddenTrendSchema } from "@/lib/types/type";

/**
 * Words, phrases and hashtags an admin has taken off the public trends list. A term is stored by
 * its `topicKey`, so "Fuel price", "fuel_price" and "#FuelPrice" are one entry.
 *
 * Hiding is applied when the list is served, not when it is computed, so it takes effect without
 * waiting for the next five-minute refresh.
 */

export const HIDDEN_TREND_LIMIT = 500;
/** How long one server instance remembers the list; the admin's own instance forgets at once. */
export const HIDDEN_TREND_TTL_MS = 30_000;
export const HIDDEN_TERM_MAX_LENGTH = 60;
export const HIDDEN_REASON_MAX_LENGTH = 200;

export type HideTerm = { term: string; key: string };

/** Turns what an admin typed (or the label of a trend) into the term and key to store. */
export function parseHideTerm(input: unknown): HideTerm | { error: string } {
  if (typeof input !== "string") return { error: "Enter a word, phrase or hashtag to hide" };
  const term = input
    .normalize("NFC")
    .trim()
    .replace(/^#+/u, "")
    .replace(/\s+/gu, " ")
    .trim()
    .toLowerCase();
  if (!term) return { error: "Enter a word, phrase or hashtag to hide" };
  if (term.length > HIDDEN_TERM_MAX_LENGTH) {
    return { error: `Keep it under ${HIDDEN_TERM_MAX_LENGTH} characters` };
  }
  const key = topicKey(term);
  if ([...key].length < 2) return { error: "That is too short to hide" };
  return { term, key };
}

export function parseHideReason(input: unknown): string | undefined | { error: string } {
  if (input === undefined || input === null || input === "") return undefined;
  if (typeof input !== "string") return { error: "Invalid reason" };
  const reason = input.trim();
  if (reason.length > HIDDEN_REASON_MAX_LENGTH) {
    return { error: `Keep the reason under ${HIDDEN_REASON_MAX_LENGTH} characters` };
  }
  return reason || undefined;
}

/**
 * Hidden when the trend is a hidden term, or contains one as a separate word: hiding a word also
 * hides "that word and the next" and `#that_word_tagged`, because the aim is to stop it appearing
 * at all. A hashtag written as one word (`#fuelwahala`) cannot be split, so it is only hidden as
 * itself.
 */
export function isTrendHidden(trend: Trend, hidden: ReadonlySet<string>): boolean {
  return hiddenKeyFor(trend, hidden) !== undefined;
}

/** The hidden entry that hides this trend: its own key, or the word inside it. */
export function hiddenKeyFor(trend: Trend, hidden: ReadonlySet<string>): string | undefined {
  if (hidden.size === 0) return undefined;
  const own = topicKey(trend.tag);
  if (hidden.has(own)) return own;
  return trend.tag
    .split(/[\s_]+/u)
    .map(topicKey)
    .find((word) => hidden.has(word));
}

async function loadHiddenKeys(): Promise<ReadonlySet<string>> {
  const db = await new MongoDBClient().init();
  const rows = await db
    .hiddenTrends()
    .find({}, { projection: { _id: 1 } })
    .limit(HIDDEN_TREND_LIMIT)
    .toArray();
  return new Set(rows.map((row) => row._id));
}

const shared = globalThis as typeof globalThis & {
  __veloHiddenTrends?: ReturnType<typeof createRefreshCache<ReadonlySet<string>>>;
};
/** The keys currently hidden, shared by every caller in this process for a short while. */
export const getHiddenTrendKeys = (shared.__veloHiddenTrends ??= createRefreshCache(
  loadHiddenKeys,
  HIDDEN_TREND_TTL_MS
));
export const forgetHiddenTrendKeys = () => getHiddenTrendKeys.reset();

type Hidden = Collection<HiddenTrendSchema>;

export async function listHiddenTrends(collection: Hidden): Promise<HiddenTrendSchema[]> {
  return collection.find({}).sort({ hiddenAt: -1 }).limit(HIDDEN_TREND_LIMIT).toArray();
}

export type HideResult = "hidden" | "already" | "full";

export async function hideTrendTerm(
  collection: Hidden,
  entry: HideTerm & { reason?: string; adminId: string }
): Promise<HideResult> {
  if (await collection.findOne({ _id: entry.key }, { projection: { _id: 1 } })) return "already";
  if ((await collection.countDocuments()) >= HIDDEN_TREND_LIMIT) return "full";
  const result = await collection.updateOne(
    { _id: entry.key },
    {
      $setOnInsert: {
        term: entry.term,
        hiddenBy: entry.adminId,
        hiddenAt: new Date().toISOString(),
        ...(entry.reason && { reason: entry.reason }),
      },
    },
    { upsert: true }
  );
  forgetHiddenTrendKeys();
  return result.upsertedCount > 0 ? "hidden" : "already";
}

/** True when the term was hidden and is now shown again. */
export async function unhideTrendKey(collection: Hidden, key: string): Promise<boolean> {
  const result = await collection.deleteOne({ _id: key });
  forgetHiddenTrendKeys();
  return result.deletedCount > 0;
}
