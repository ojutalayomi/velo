/**
 * Replaces the raw session token in every `Tokens` row with its SHA-256, and removes the rows of
 * sessions that have already expired.
 *
 * Sessions used to be stored as the token itself, so anyone able to read the database could sign in
 * as any user. Now only the hash is stored. Rows that still hold a raw token keep working (they are
 * found by it and hashed the first time they are used), so nobody is signed out; this script just
 * finishes the job for rows nobody uses again.
 *
 * Deploy the web app first, then:
 *
 *   npx tsx --env-file=.env.local src/scripts/hash-session-tokens.ts          # dry run, changes nothing
 *   npx tsx --env-file=.env.local src/scripts/hash-session-tokens.ts --apply  # does it
 *
 * Safe to run again, and worth running once more after the deploy has finished rolling out: an
 * older instance can still write a row with a raw token until it is replaced.
 */

import { legacyRowUpgrade } from "../lib/sessions";
import { MongoDBClient } from "../lib/mongodb";

const BATCH = 500;

async function hashSessionTokens() {
  const apply = process.argv.includes("--apply");
  const db = await new MongoDBClient().init();
  const tokens = db.tokens();

  const legacy = { token: { $exists: true } };
  // `expiresAt` is an ISO string, which sorts the same as the time it stands for.
  const expired = { expiresAt: { $lt: new Date().toISOString() } };

  const [total, withRaw, expiredCount, expiredRaw] = await Promise.all([
    tokens.countDocuments({}),
    tokens.countDocuments(legacy),
    tokens.countDocuments(expired),
    tokens.countDocuments({ ...legacy, ...expired }),
  ]);
  console.log(`${total} session rows: ${withRaw} still hold a raw token, ${expiredCount} have expired.`);
  console.log(`${expiredRaw} expired rows hold a raw token (these are deleted, not hashed).`);

  if (!apply) {
    console.log("Dry run: nothing changed. Run again with --apply.");
    return;
  }

  const removed = await tokens.deleteMany(expired);
  console.log(`Deleted ${removed.deletedCount} expired rows.`);

  let hashed = 0;
  for (;;) {
    const rows = await tokens.find(legacy, { projection: { _id: 1, token: 1 } }).limit(BATCH).toArray();
    if (rows.length === 0) break;
    const result = await tokens.bulkWrite(
      rows.map((row) => {
        const { filter, update } = legacyRowUpgrade(row);
        return { updateOne: { filter, update } };
      }),
      { ordered: false }
    );
    hashed += result.modifiedCount;
    // A row that changed under us stays raw and would be fetched again: stop rather than loop forever.
    if (result.modifiedCount === 0) break;
  }
  console.log(`Hashed ${hashed} rows.`);

  const left = await tokens.countDocuments(legacy);
  console.log(left === 0 ? "No raw tokens remain." : `${left} rows still hold a raw token: run it again.`);
}

hashSessionTokens()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
