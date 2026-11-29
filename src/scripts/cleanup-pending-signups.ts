/**
 * Removes sign-ups nobody confirmed within a day, with the personal chat made for each. They no
 * longer hold their username anyway (the next person to ask for it takes it); this just tidies up.
 *
 *   npm run cleanup:pending-signups            # lists them, changes nothing
 *   npm run cleanup:pending-signups -- --apply # removes them
 */

import { purgePendingSignup, stalePendingSignups } from "../lib/pendingSignups";
import { MongoDBClient } from "../lib/mongodb";

async function main() {
  const apply = process.argv.includes("--apply");
  const db = await new MongoDBClient().init();
  const stale = await stalePendingSignups(db);
  console.log(`${stale.length} unconfirmed sign-ups older than a day.`);
  if (!apply) {
    for (const u of stale.slice(0, 20)) console.log(`  ${u.username} <${u.email}> ${u.time}`);
    console.log("Dry run. Re-run with --apply to remove them.");
    return;
  }
  let removed = 0;
  for (const u of stale) if (await purgePendingSignup(db, u)) removed++;
  console.log(`Removed ${removed}.`);
}

main()
  .catch((error) => {
    console.error("Cleanup failed:", error);
    process.exitCode = 1;
  })
  .finally(() => process.exit());
