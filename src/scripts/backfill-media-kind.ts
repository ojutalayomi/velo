/**
 * Stores `MediaKind` ("image", "video", or "none" without media) on posts, quotes and replies made
 * before the field existed, so the explore photos and videos tabs can read it from an index.
 *
 * Order: deploy the socket server (it sets the field on new posts), run this, check the count
 * reaches zero, then deploy web. The explore photos and videos tabs read only this field, so a post
 * left untagged does not appear in them; rerun this to tag it.
 *
 *   npx tsx --env-file=.env.local src/scripts/backfill-media-kind.ts          # dry run, changes nothing
 *   npx tsx --env-file=.env.local src/scripts/backfill-media-kind.ts --apply  # does it
 *
 * Safe to run again: it only touches documents that have media and no MediaKind, and never
 * overwrites one that was tagged in the meantime.
 */
import type { Document } from "mongodb";

import { planMediaKindUpdates, toBulkOps, UNTAGGED, UNTAGGED_MEDIA, UNTAGGED_TEXT_ONLY } from "../lib/mediaKindBackfill";
import { MongoDBClient } from "../lib/mongodb";

const BATCH = 1000;

async function main() {
  const apply = process.argv.includes("--apply");
  const db = await new MongoDBClient().init();
  const collections = [
    ["Posts", db.posts()],
    ["Posts_Shares", db.postsShares()],
    ["Posts_Comments", db.postsComments()],
  ] as const;

  for (const [name, collection] of collections) {
    const withMedia = await collection.countDocuments(UNTAGGED_MEDIA as never);
    const textOnly = await collection.countDocuments(UNTAGGED_TEXT_ONLY as never);
    console.log(`${name}: ${withMedia} with media and ${textOnly} without, none tagged yet`);
    if (!apply || withMedia + textOnly === 0) continue;

    // Posts without media are all "none": one update on the server, no reading.
    const settled = await collection.updateMany(UNTAGGED_TEXT_ONLY as never, { $set: { MediaKind: "none" } });

    let updated = 0;
    let skipped = 0;
    let after: unknown = null;
    for (;;) {
      const filter: Document = after ? { ...UNTAGGED_MEDIA, _id: { $gt: after } } : { ...UNTAGGED_MEDIA };
      const page = (await collection
        .find(filter as never, { projection: { Image: 1 } })
        .sort({ _id: 1 })
        .limit(BATCH)
        .toArray()) as unknown as { _id: import("mongodb").ObjectId; Image?: unknown }[];
      if (page.length === 0) break;
      after = page[page.length - 1]._id;
      const plan = planMediaKindUpdates(page);
      skipped += plan.skipped;
      if (plan.updates.length > 0) {
        const result = await collection.bulkWrite(toBulkOps(plan.updates) as never, { ordered: false });
        updated += result.modifiedCount;
      }
    }
    const remaining = await collection.countDocuments(UNTAGGED as never);
    console.log(
      `  tagged ${updated} with media and ${settled.modifiedCount} without, skipped ${skipped} (no readable first link), still untagged ${remaining}`
    );
  }
  if (!apply) console.log("\nDry run. Re-run with --apply to tag them.");
}

main()
  .catch((error) => {
    console.error("Backfill failed:", error);
    process.exitCode = 1;
  })
  .finally(() => process.exit());
