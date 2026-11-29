/**
 * Gives every comment the audience of the thread it belongs to. Comments used to keep whatever
 * audience their author's client sent, so a comment under a friends-only or private post could be
 * saved as public and show up in public search.
 *
 *   npm run repair:comment-audience            # shows what is off, changes nothing
 *   npm run repair:comment-audience -- --apply # fixes it
 *
 * Safe to run again. Deploy the socket server first, so new comments are already saved correctly.
 */

import { planCommentAudienceFixes, threadRootIds } from "../lib/commentAudience";
import { MongoDBClient } from "../lib/mongodb";

const BATCH = 1000;

async function main() {
  const apply = process.argv.includes("--apply");
  const db = await new MongoDBClient().init();

  const comments = await db
    .postsComments()
    .find({}, { projection: { _id: 0, PostID: 1, ParentId: 1, Visibility: 1, WhoCanComment: 1 } })
    .toArray();
  const rootIds = [...new Set([...threadRootIds(comments as never).values()].filter((id): id is string => !!id))];

  const roots: { PostID: string; Visibility?: unknown; WhoCanComment?: unknown }[] = [];
  for (let i = 0; i < rootIds.length; i += BATCH) {
    const filter = { PostID: { $in: rootIds.slice(i, i + BATCH) } };
    const projection = { _id: 0, PostID: 1, Visibility: 1, WhoCanComment: 1 };
    roots.push(...(await db.posts().find(filter, { projection }).toArray()));
    roots.push(...(await db.postsShares().find(filter, { projection }).toArray()));
  }

  const fixes = planCommentAudienceFixes(comments as never, roots);
  console.log(`${comments.length} comments, ${fixes.length} with an audience that differs from their thread's.`);
  for (const f of fixes.slice(0, 20)) console.log(`  ${f.PostID}: -> ${f.Visibility} / replies ${f.WhoCanComment}`);
  if (fixes.length > 20) console.log(`  ... and ${fixes.length - 20} more`);
  if (!apply) {
    console.log("Dry run. Re-run with --apply to fix them.");
    return;
  }
  for (let i = 0; i < fixes.length; i += BATCH) {
    await db.postsComments().bulkWrite(
      fixes.slice(i, i + BATCH).map((f) => ({
        updateOne: { filter: { PostID: f.PostID }, update: { $set: { Visibility: f.Visibility, WhoCanComment: f.WhoCanComment } } },
      }))
    );
  }
  console.log(`Fixed ${fixes.length}.`);
}

main()
  .catch((error) => {
    console.error("Repair failed:", error);
    process.exitCode = 1;
  })
  .finally(() => process.exit());
