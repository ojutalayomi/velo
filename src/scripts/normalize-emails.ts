/**
 * Stores every address in lower case and adds the case-insensitive unique index the app relies on
 * (`email_ci_unique`), so one inbox can only ever be one account.
 *
 * Safe order: deploy the web app first (it finds accounts whatever case they are stored in), then
 *
 *   npm run migrate:emails            # dry run: shows what would change, changes nothing
 *   npm run migrate:emails -- --apply # does it
 *
 * If two accounts share an address once case is ignored, those are listed and left alone, and the
 * index is NOT created until you have merged or removed one of each pair. Run it again afterwards.
 */

import { planEmailMigration } from "../lib/emailMigration";
import { EMAIL_COLLATION, EMAIL_INDEX_NAME } from "../lib/emailRules";
import { MongoDBClient } from "../lib/mongodb";

async function main() {
  const apply = process.argv.includes("--apply");
  const db = await new MongoDBClient().init();
  const users = db.users();

  const rows = await users.find({}, { projection: { _id: 1, email: 1 } }).toArray();
  const plan = planEmailMigration(rows);
  console.log(`${rows.length} accounts: ${plan.rewrite.length} to lower-case, ${plan.collisions.length} clashing, ${plan.missing.length} without an address.`);
  for (const c of plan.collisions) console.log(`  CLASH ${c.email}: ${c.ids.map(String).join(", ")}`);

  if (!apply) {
    console.log("Dry run. Re-run with --apply to make the changes.");
    return;
  }

  for (const r of plan.rewrite) await users.updateOne({ _id: r._id as never, email: r.from }, { $set: { email: r.to } });
  console.log(`Lower-cased ${plan.rewrite.length} addresses.`);

  if (plan.collisions.length > 0) {
    console.log("Index NOT created: resolve the clashes above, then run this again.");
    process.exitCode = 1;
    return;
  }
  await users.createIndex(
    { email: 1 },
    { name: EMAIL_INDEX_NAME, unique: true, collation: EMAIL_COLLATION, partialFilterExpression: { email: { $type: "string" } } }
  );
  console.log(`Index ${EMAIL_INDEX_NAME} is in place.`);
}

main()
  .catch((error) => {
    console.error("Migration failed:", error);
    process.exitCode = 1;
  })
  .finally(() => process.exit());
