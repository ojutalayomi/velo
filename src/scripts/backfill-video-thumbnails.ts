/**
 * Makes the small JPEG that explore shows (`Thumbnail`) for video posts and quotes made before the
 * composer did it (`lib/videoThumbnail.ts`). Needs ffmpeg. Safe to re-run: a post that has a
 * thumbnail is left alone, and a video that fails is logged and tried again next time. The videos
 * themselves are only ever read.
 *
 *   npm run backfill:video-thumbnails                              # dry run, changes nothing
 *   npm run backfill:video-thumbnails -- --limit=5 --apply=<db>    # writes, for the first 5 posts
 *   npm run backfill:video-thumbnails -- --apply=<db>              # writes; <db> must be the database it is pointed at
 *
 * The region is AWS_REGION, or without one the region in the video's own link.
 */
import { randomBytes } from "node:crypto";
import { createWriteStream, mkdtempSync, rmSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

import { MongoDBClient } from "../lib/mongodb";
import { s3ObjectUrl } from "../lib/types/s3";
import { requireFfmpeg, writeVideoFrame } from "../lib/videoFrame";
import {
  jobKey,
  MISSING_THUMBNAIL,
  parseLimit,
  pickPost,
  planJobs,
  POST_BUCKET,
  regionOfLink,
  runJob,
  runPool,
  thumbnailKey,
  type BackfillRow,
  type Job,
  type SkipReason,
  type Target,
} from "../lib/videoThumbnailBackfill";

const AT_ONCE = 2;
const DOWNLOAD_TIMEOUT_MS = 120_000;
const LISTED = 20;

type Name = "Posts" | "Posts_Shares";

const clients = new Map<string, S3Client>();
function s3For(region: string): S3Client {
  let client = clients.get(region);
  if (!client) {
    client = new S3Client({
      region,
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ || "",
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || "",
      },
    });
    clients.set(region, client);
  }
  return client;
}

/** Downloads the video, takes the frame, uploads it. Null when the file has no picture. */
async function makeThumbnail(job: Job<Name>, tempRoot: string): Promise<string | null> {
  const region = process.env.AWS_REGION || regionOfLink(job.video);
  if (!region) throw new Error("no AWS_REGION, and the video's link doesn't name a region");
  const folder = await mkdtemp(join(tempRoot, "video-"));
  try {
    const input = join(folder, "video");
    const output = join(folder, "thumbnail.jpg");
    const response = await fetch(job.video, { redirect: "error", signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    if (!response.ok || !response.body) throw new Error(`download answered ${response.status}`);
    await pipeline(Readable.fromWeb(response.body as never), createWriteStream(input));
    if (!(await writeVideoFrame(input, output))) return null;

    const key = thumbnailKey(job.userId, new Date(), randomBytes(8).toString("hex"));
    await s3For(region).send(
      new PutObjectCommand({ Bucket: POST_BUCKET, Key: key, Body: await readFile(output), ContentType: "image/jpeg" })
    );
    return s3ObjectUrl(`https://${POST_BUCKET}.s3.${region}.amazonaws.com/`, key);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

async function main() {
  const limit = parseLimit(process.argv);
  await requireFfmpeg();

  const wrapper = await new MongoDBClient().init();
  const db = await wrapper.getDb();
  const target = process.argv.find((arg) => arg.startsWith("--apply="))?.slice("--apply=".length);
  if (target !== undefined && target !== db.databaseName) {
    throw new Error(`--apply=${target} does not match the database in use (${db.databaseName}). Nothing was changed.`);
  }
  if (target !== undefined && !(process.env.AWS_ACCESS_KEY_ && process.env.AWS_SECRET_ACCESS_KEY)) {
    throw new Error("AWS_ACCESS_KEY_ and AWS_SECRET_ACCESS_KEY are needed to upload. Nothing was changed.");
  }

  // Posts_Shares also holds plain reposts, which show the original post and have no media of their own.
  const sources: { name: Name; only: Record<string, unknown> }[] = [
    { name: "Posts", only: {} },
    { name: "Posts_Shares", only: { Type: "quote" } },
  ];
  const skipped: Record<SkipReason, number> = { image: 0, audio: 0, notOurs: 0, owner: 0 };
  const posts: (Target<Name> & { userId: string; video: string })[] = [];
  /** Thumbnails from an earlier run or the composer, by author and video. */
  const existing = new Map<string, string>();
  for (const { name, only } of sources) {
    const collection = db.collection<BackfillRow>(name);
    for await (const row of collection
      .find({ ...only, ...MISSING_THUMBNAIL } as never, { projection: { PostID: 1, UserId: 1, Image: 1 } })
      .sort({ _id: 1 })) {
      const pick = pickPost(row);
      if (pick.ok) posts.push({ collection: name, postId: pick.postId, userId: pick.userId, video: pick.video });
      else skipped[pick.reason] += 1;
    }
    for await (const row of collection.find({ ...only, Thumbnail: { $gt: "" } } as never, {
      projection: { PostID: 1, UserId: 1, Image: 1, Thumbnail: 1 },
    })) {
      const pick = pickPost(row);
      if (pick.ok) existing.set(jobKey(pick.userId, pick.video), String(row.Thumbnail));
    }
  }
  const chosen = posts.slice(0, limit);
  const jobs = planJobs(chosen);

  console.log(`${db.databaseName}: ${posts.length} video posts without a thumbnail`);
  for (const { name } of sources) console.log(`  ${name}: ${posts.filter((p) => p.collection === name).length}`);
  console.log(
    `Skipped: ${skipped.image} lead with a photo, ${skipped.audio} audio, ${skipped.notOurs} not in the ${POST_BUCKET} bucket, ${skipped.owner} without a usable author or post id`
  );
  if (limit !== undefined) console.log(`--limit=${limit}: taking ${chosen.length} of them`);

  if (target === undefined) {
    console.log(`\nWould change ${chosen.length} posts, from ${jobs.length} different videos:`);
    for (const post of chosen.slice(0, LISTED)) console.log(`  ${post.collection} ${post.postId}`);
    if (chosen.length > LISTED) console.log(`  ... and ${chosen.length - LISTED} more`);
    console.log(`\nDry run. Re-run with --apply=${db.databaseName} to make them.`);
    return;
  }

  const tempRoot = mkdtempSync(join(tmpdir(), "oyagist-thumbnails-"));
  const cleanUp = () => rmSync(tempRoot, { recursive: true, force: true });
  process.once("SIGINT", () => {
    cleanUp();
    process.exit(130);
  });
  const totals = { saved: 0, skipped: 0, noPicture: 0, failed: 0 };
  // The same conditions as when it was picked: a post edited, deleted or done in the meantime is left alone.
  const untouched = (postId: string, video: string) =>
    ({ PostID: postId, "Image.0": video, Thumbnail: MISSING_THUMBNAIL.Thumbnail }) as never;
  try {
    await runPool(jobs, AT_ONCE, async (job) => {
      const ids = job.targets.map((t) => t.postId).join(", ");
      try {
        const result = await runJob(job, {
          existing: existing.get(jobKey(job.userId, job.video)),
          stillNeeds: async (t, video) =>
            (await db.collection(t.collection).findOne(untouched(t.postId, video), { projection: { _id: 1 } })) !== null,
          make: (j) => makeThumbnail(j, tempRoot),
          save: async (t, video, thumbnail) =>
            (await db.collection(t.collection).updateOne(untouched(t.postId, video), { $set: { Thumbnail: thumbnail } }))
              .modifiedCount === 1,
        });
        totals.saved += result.saved.length;
        totals.skipped += result.skipped.length;
        totals.noPicture += result.noPicture.length;
        if (result.saved.length) console.log(`done ${result.saved.join(", ")}`);
        if (result.noPicture.length) console.log(`no picture in the file (sound only): ${result.noPicture.join(", ")}`);
        if (result.unused) console.log(`uploaded but not used, its post changed meanwhile: ${result.unused}`);
      } catch (error) {
        totals.failed += job.targets.length;
        console.error(`failed ${ids}: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
  } finally {
    cleanUp();
  }
  console.log(
    `\n${db.databaseName}: ${totals.saved} posts given a thumbnail, ${totals.noPicture} sound only, ${totals.skipped} changed meanwhile, ${totals.failed} failed`
  );
  if (totals.failed > 0) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error("Backfill failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => process.exit());
