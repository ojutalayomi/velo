/**
 * Builds the performance indexes the API relies on (see lib/performanceIndexes.ts).
 * Safe to re-run: indexes that already exist are skipped.
 *
 *   npx tsx src/scripts/create-indexes.ts            # dry run, lists what is missing
 *   npx tsx src/scripts/create-indexes.ts --apply    # builds them
 */
import { ensurePerformanceIndexes } from "../lib/performanceIndexes";
import { MongoDBClient } from "../lib/mongodb";

async function main() {
  const apply = process.argv.includes("--apply");
  const wrapper = await new MongoDBClient().init();
  const db = await wrapper.getDb();
  const reports = await ensurePerformanceIndexes(db, { dryRun: !apply });
  for (const r of reports) {
    console.log(`${r.status.padEnd(13)} ${r.collection}.${r.name}${r.error ? `  (${r.error})` : ""}`);
  }
  if (!apply) console.log("\nDry run. Re-run with --apply to build the missing indexes.");
  if (reports.some((r) => r.status === "failed")) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error("Index build failed:", error);
    process.exitCode = 1;
  })
  .finally(() => process.exit());
