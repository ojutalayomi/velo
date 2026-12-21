import { ObjectId } from "mongodb";

import { MongoDBClient } from "@/lib/mongodb";
import { SITE_SETTINGS_ID, type ReadOnlyState } from "@/lib/readOnly";

/*
 * Whether writes are refused right now. Asked on every write request, so the answer is kept for a
 * few seconds; the admin action clears it on the instance that handled it, others catch up within
 * the window. If the database cannot be reached the answer is "no": an outage must not silence everyone.
 */
export const READ_ONLY_CACHE_MS = 10_000;

type Site = { on: boolean; message?: string };
let siteCache: { value: Site; at: number } | null = null;
const userCache = new Map<string, { value: { readOnly: boolean; admin: boolean }; at: number }>();
const MAX_USERS = 5000;

export function clearReadOnlyCache() {
  siteCache = null;
  userCache.clear();
}

async function readSite(): Promise<Site> {
  if (siteCache && Date.now() - siteCache.at < READ_ONLY_CACHE_MS) return siteCache.value;
  const db = await new MongoDBClient().init();
  const doc = await (await db.getDb()).collection("Site_Settings").findOne({ _id: SITE_SETTINGS_ID as never });
  const value = {
    on: doc?.readOnly === true,
    message: typeof doc?.readOnlyMessage === "string" ? doc.readOnlyMessage : undefined,
  };
  siteCache = { value, at: Date.now() };
  return value;
}

async function readUser(userId: string) {
  const hit = userCache.get(userId);
  if (hit && Date.now() - hit.at < READ_ONLY_CACHE_MS) return hit.value;
  const none = { readOnly: false, admin: false };
  if (!ObjectId.isValid(userId)) return none;
  const db = await new MongoDBClient().init();
  const user = await db.users().findOne({ _id: new ObjectId(userId) }, { projection: { readOnly: 1, role: 1 } });
  const value = { readOnly: user?.readOnly === true, admin: user?.role === "admin" };
  if (userCache.size >= MAX_USERS) userCache.delete(userCache.keys().next().value as string);
  userCache.set(userId, { value, at: Date.now() });
  return value;
}

export async function getReadOnlyState(userId?: string | null): Promise<ReadOnlyState> {
  try {
    const [site, user] = await Promise.all([
      readSite(),
      userId ? readUser(userId) : Promise.resolve({ readOnly: false, admin: false }),
    ]);
    return { site: site.on, siteMessage: site.message, user: user.readOnly, admin: user.admin };
  } catch (error) {
    console.error("Read-only check failed:", error);
    return { site: false, user: false };
  }
}
