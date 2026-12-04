/**
 * Chat files are private, so every link we hand out is signed at read time. Links are aligned to
 * a 12 hour window: everyone who asks inside the same window gets the identical link for a file
 * (so browsers and the media cache can reuse it), and a link stays valid for three windows from
 * the start of its window (24 to 36 hours). Keep in step with velo-socket/src/lib/signedFiles.ts.
 */
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { CHAT_FILES_BUCKET } from "@/lib/chatFiles";

export const SIGN_WINDOW_MS = 12 * 60 * 60 * 1000;
export const LINK_LIFETIME_SECONDS = (3 * SIGN_WINDOW_MS) / 1000;

/** Which access key signs the links (exported for the test). */
export const signingKeyId = () => process.env.AWS_ACCESS_KEY_ || process.env.AWS_ACCESS_KEY_ID || "";

export type Presign = (bucket: string, key: string, signingDate: Date, expiresIn: number) => Promise<string>;

let client: S3Client | null = null;
const defaultPresign: Presign = (bucket, key, signingDate, expiresIn) => {
  client ??= new S3Client({
    region: process.env.AWS_REGION,
    credentials: {
      // Ours first: hosting platforms inject their own AWS_ACCESS_KEY_ID, which cannot read our buckets.
      accessKeyId: signingKeyId(),
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || "",
    },
  });
  return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn, signingDate });
};

export function signingWindowStart(nowMs: number): Date {
  return new Date(Math.floor(nowMs / SIGN_WINDOW_MS) * SIGN_WINDOW_MS);
}

type FileLike = { key?: string; url?: string };

export function keyOfAttachment(att: FileLike): string | null {
  if (att.key) return String(att.key);
  if (!att.url) return null;
  try {
    return decodeURIComponent(new URL(att.url).pathname.slice(1)) || null;
  } catch {
    return null;
  }
}

/** Copies of the attachments whose `url` is a signed link. A failed upload (empty url) stays empty. */
export async function signAttachments<T extends FileLike>(
  attachments: T[],
  nowMs: number = Date.now(),
  presign: Presign = defaultPresign
): Promise<T[]> {
  const start = signingWindowStart(nowMs);
  return Promise.all(
    attachments.map(async (att) => {
      if (!att.url) return att;
      const key = keyOfAttachment(att);
      if (!key) return att;
      return { ...att, url: await presign(CHAT_FILES_BUCKET, key, start, LINK_LIFETIME_SECONDS) };
    })
  );
}
