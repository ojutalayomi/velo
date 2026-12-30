import { MongoDBClient } from "@/lib/mongodb";
import { DEFAULT_POST_LIMITS, readPostLimits, type PostLimits } from "@/lib/postLimits";
import { SITE_SETTINGS_ID } from "@/lib/readOnly";

/** Asked for with every site-status check, so the answer is kept for a few seconds. */
const CACHE_MS = 10_000;
let cache: { value: PostLimits; at: number } | null = null;

export function clearPostLimitsCache() {
  cache = null;
}

/** The caption limits in force. If the database can't be read the defaults apply. */
export async function getPostLimits(): Promise<PostLimits> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  try {
    const db = await new MongoDBClient().init();
    const doc = await (await db.getDb())
      .collection("Site_Settings")
      .findOne({ _id: SITE_SETTINGS_ID as never }, { projection: { postLimits: 1 } });
    const value = readPostLimits(doc?.postLimits);
    cache = { value, at: Date.now() };
    return value;
  } catch (error) {
    console.error("Could not read the caption limits:", error);
    return DEFAULT_POST_LIMITS;
  }
}
