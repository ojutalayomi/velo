import { isAudioUrl, mediaKindOf } from "@/lib/mediaType";
import { BUCKETNAME } from "@/lib/types/s3";

/**
 * Rules for `scripts/backfill-video-thumbnails.ts`: which old posts get a thumbnail, who shares one,
 * and what the new object is called. No database, S3 or ffmpeg in here, so all of it can be tested.
 */

/** Posts and quotes with media and no thumbnail; `null` also matches a field that isn't there. */
export const MISSING_THUMBNAIL = { "Image.0": { $exists: true }, Thumbnail: { $in: [null, ""] } };

/** The same hosts the socket server accepts for post media (`velo-socket/src/lib/postMedia.ts`). */
const POST_BUCKET_HOST = /^post-s\.s3([.-][a-z0-9-]+)*\.amazonaws\.com$/;
const REGION = /[.-]([a-z]{2}(?:-[a-z]+)+-\d+)\.amazonaws\.com$/;
const OBJECT_ID = /^[0-9a-f]{24}$/i;

export type BackfillRow = { PostID?: unknown; UserId?: unknown; Image?: unknown; Thumbnail?: unknown };
/** "owner": the author's id isn't one the socket server could later prove the thumbnail belongs to. */
export type SkipReason = "image" | "audio" | "notOurs" | "owner";
export type Pick = { ok: true; postId: string; userId: string; video: string } | { ok: false; reason: SkipReason };

function postBucketHost(link: string): string | null {
  try {
    const url = new URL(link);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.pathname.length < 2) return null;
    return POST_BUCKET_HOST.test(url.hostname) ? url.hostname : null;
  } catch {
    return null;
  }
}

/** The region a post bucket link names, if it names one. */
export const regionOfLink = (link: string): string | undefined =>
  REGION.exec(postBucketHost(link) ?? "")?.[1];

/** Whether a post gets a thumbnail, judged by its first item, which is the one explore shows. */
export function pickPost(row: BackfillRow): Pick {
  const first: unknown = Array.isArray(row.Image) ? row.Image[0] : undefined;
  if (typeof first !== "string" || !first) return { ok: false, reason: "notOurs" };
  if (mediaKindOf([first]) === "image") return { ok: false, reason: "image" };
  if (isAudioUrl(first)) return { ok: false, reason: "audio" };
  if (!postBucketHost(first)) return { ok: false, reason: "notOurs" };
  const userId = String(row.UserId ?? "");
  if (!OBJECT_ID.test(userId) || typeof row.PostID !== "string" || !row.PostID) return { ok: false, reason: "owner" };
  return { ok: true, postId: row.PostID, userId, video: first };
}

export type Target<C extends string = string> = { collection: C; postId: string };
export type Job<C extends string = string> = { userId: string; video: string; targets: Target<C>[] };

/** One author's use of one video. Two authors never share a thumbnail: it is deleted with its owner's post. */
export const jobKey = (userId: string, video: string) => `${userId.toLowerCase()} ${video}`;

/** Groups posts so each author's video is worked on once, however many posts show it. */
export function planJobs<C extends string>(posts: (Target<C> & { userId: string; video: string })[]): Job<C>[] {
  const jobs = new Map<string, Job<C>>();
  for (const { collection, postId, userId, video } of posts) {
    const key = jobKey(userId, video);
    const job = jobs.get(key) ?? { userId, video, targets: [] };
    job.targets.push({ collection, postId });
    jobs.set(key, job);
  }
  return [...jobs.values()];
}

/** `YYYY/MM/DD/<author>/thumbnail-<random>.jpg`: the socket server reads the owner from the fourth part. */
export function thumbnailKey(userId: string, date: Date, random: string): string {
  return `${date.toISOString().slice(0, 10).replace(/-/g, "/")}/${userId}/thumbnail-${random}.jpg`;
}

export const POST_BUCKET = BUCKETNAME.ARTICLE;

/** `--limit=<n>`: undefined when absent; anything but a positive whole number is an error. */
export function parseLimit(args: string[]): number | undefined {
  const arg = args.find((a) => a === "--limit" || a.startsWith("--limit="));
  if (arg === undefined) return undefined;
  const value = arg.slice("--limit=".length);
  if (!/^[1-9]\d*$/.test(value)) throw new Error("--limit needs a positive whole number, like --limit=5.");
  return Number(value);
}

/** Runs `work` over the items, at most `size` at a time. `work` must handle its own errors. */
export async function runPool<T>(items: T[], size: number, work: (item: T) => Promise<void>): Promise<void> {
  const queue = items[Symbol.iterator]();
  await Promise.all(
    Array.from({ length: size }, async () => {
      for (const item of queue) await work(item);
    })
  );
}

export type JobDeps<C extends string> = {
  /** A thumbnail this author already has for this video. */
  existing?: string;
  /** Whether the post is still there, still leads with the video and still has no thumbnail. */
  stillNeeds: (target: Target<C>, video: string) => Promise<boolean>;
  /** Makes and uploads the picture; null when the file has no picture in it (a sound recording). */
  make: (job: Job<C>) => Promise<string | null>;
  /** Sets the field under the same conditions as `stillNeeds`; false when they no longer hold. */
  save: (target: Target<C>, video: string, thumbnail: string) => Promise<boolean>;
};
export type JobResult = { saved: string[]; skipped: string[]; noPicture: string[]; unused?: string };

/** Gives one video's posts their thumbnail. Rejects if it couldn't be made or saved. */
export async function runJob<C extends string>(job: Job<C>, deps: JobDeps<C>): Promise<JobResult> {
  const result: JobResult = { saved: [], skipped: [], noPicture: [] };
  const targets: Target<C>[] = [];
  for (const target of job.targets) {
    if (await deps.stillNeeds(target, job.video)) targets.push(target);
    else result.skipped.push(target.postId);
  }
  if (targets.length === 0) return result;

  const thumbnail = deps.existing ?? (await deps.make(job));
  if (!thumbnail) return { ...result, noPicture: targets.map((t) => t.postId) };
  for (const target of targets) {
    const saved = await deps.save(target, job.video, thumbnail);
    (saved ? result.saved : result.skipped).push(target.postId);
  }
  if (result.saved.length === 0 && !deps.existing) result.unused = thumbnail;
  return result;
}
