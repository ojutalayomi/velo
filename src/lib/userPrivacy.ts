import { MongoDBClient } from "@/lib/mongodb";

export const PRIVACY_DEFAULTS = {
  loginAlerts: true,
  showOnlineStatus: true,
  showLastSeen: true,
  showReadReceipts: true,
  showTypingStatus: true,
  /** Whether other people may add this user's chat messages (and, later, reels) to their own status. */
  allowStatusSharing: true,
} as const;

export type PrivacySettings = { -readonly [K in keyof typeof PRIVACY_DEFAULTS]: boolean };
export const PRIVACY_KEYS = Object.keys(PRIVACY_DEFAULTS) as (keyof PrivacySettings)[];

/**
 * Reads a user's saved privacy settings (two-factor is not one of them: it lives in `Two_Factor`, which a
 * client cannot write, see `lib/twoFactor.ts`), falling back to the defaults. */
export async function getPrivacySettings(userId: string): Promise<PrivacySettings> {
  const db = await new MongoDBClient().init();
  const doc = (await db.userSettings().findOne({ userId })) as Record<string, unknown> | null;
  const out = { ...PRIVACY_DEFAULTS } as PrivacySettings;
  for (const key of PRIVACY_KEYS) {
    if (typeof doc?.[key] === "boolean") out[key] = doc[key] as boolean;
  }
  return out;
}

/** Whether other people may see this user's last seen time. */
export async function canShowLastSeen(userId: string): Promise<boolean> {
  return (await getPrivacySettings(userId)).showLastSeen;
}

/**
 * Which of these users hide their last seen time. One query for the whole list instead of one per
 * user; a user with no saved settings shows it (the default).
 */
export async function usersHidingLastSeen(userIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (ids.length === 0) return new Set();
  const db = await new MongoDBClient().init();
  const docs = await db
    .userSettings()
    .find({ userId: { $in: ids } }, { projection: { userId: 1, showLastSeen: 1 } })
    .toArray();
  return new Set(
    docs
      .filter((doc) => (doc as Record<string, unknown>).showLastSeen === false)
      .map((doc) => String(doc.userId))
  );
}

/**
 * Whether other people may add this user's messages and reels to their own status. On unless the
 * user switched it off; a user with no saved settings allows it.
 */
export async function allowsStatusSharing(userId: string, db?: MongoDBClient): Promise<boolean> {
  const client = db ?? (await new MongoDBClient().init());
  const doc = (await client.userSettings().findOne({ userId }, { projection: { allowStatusSharing: 1 } })) as
    | Record<string, unknown>
    | null;
  return doc?.allowStatusSharing !== false;
}
