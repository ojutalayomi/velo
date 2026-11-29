import { MongoDBClient } from "@/lib/mongodb";

export const PRIVACY_DEFAULTS = {
  twoFactorAuth: false,
  loginAlerts: true,
  showOnlineStatus: true,
  showLastSeen: true,
  showReadReceipts: true,
  showTypingStatus: true,
} as const;

export type PrivacySettings = { -readonly [K in keyof typeof PRIVACY_DEFAULTS]: boolean };
export const PRIVACY_KEYS = Object.keys(PRIVACY_DEFAULTS) as (keyof PrivacySettings)[];

/** Reads a user's saved privacy settings, falling back to the defaults. */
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
