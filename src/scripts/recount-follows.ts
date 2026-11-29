/**
 * Makes each user's `followers` and `following` counters match the `Followers` collection, which is
 * the truth. The counters are bumped one at a time by the follow endpoint, so they drift whenever a
 * request dies half-way, an account's follows are removed some other way, or an old bug left them off.
 *
 *   npm run recount:follows            # shows what is off, changes nothing
 *   npm run recount:follows -- --apply # fixes it
 *
 * Safe to run again. A follow made while it runs may leave one counter a step off until the next run.
 */

import { planFollowCounts } from "../lib/followCounts";
import { MongoDBClient } from "../lib/mongodb";

async function main() {
  const apply = process.argv.includes("--apply");
  const db = await new MongoDBClient().init();

  const [followedBy, followingOf, users] = await Promise.all([
    db.followers().aggregate<{ _id: string; count: number }>([{ $group: { _id: "$followedId", count: { $sum: 1 } } }]).toArray(),
    db.followers().aggregate<{ _id: string; count: number }>([{ $group: { _id: "$followerId", count: { $sum: 1 } } }]).toArray(),
    db.users().find({}, { projection: { _id: 1, followers: 1, following: 1 } }).toArray(),
  ]);

  const fixes = planFollowCounts(users, followedBy, followingOf);
  console.log(`${users.length} accounts, ${fixes.length} with counters that are off.`);
  for (const f of fixes.slice(0, 20)) {
    console.log(`  ${String(f._id)}: followers ${f.was.followers} -> ${f.followers}, following ${f.was.following} -> ${f.following}`);
  }
  if (fixes.length > 20) console.log(`  ... and ${fixes.length - 20} more`);
  if (!apply) {
    console.log("Dry run. Re-run with --apply to fix them.");
    return;
  }
  if (fixes.length) {
    await db.users().bulkWrite(
      fixes.map((f) => ({ updateOne: { filter: { _id: f._id as never }, update: { $set: { followers: f.followers, following: f.following } } } }))
    );
  }
  console.log(`Fixed ${fixes.length}.`);
}

main()
  .catch((error) => {
    console.error("Recount failed:", error);
    process.exitCode = 1;
  })
  .finally(() => process.exit());
