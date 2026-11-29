import { DeleteObjectsCommand, S3Client } from "@aws-sdk/client-s3";

/** Where chat attachments live (the socket server writes them there, and deletes single files from it). */
export const CHAT_FILES_BUCKET = "files-for-chat";

const BATCH = 1000; // S3 takes at most 1000 keys per delete request

/** Keys we will pass to S3: non-empty strings. Anything else is dropped, never guessed at. */
export const usableKeys = (keys: string[]) => keys.filter((k) => typeof k === "string" && k.length > 0);

/**
 * Deletes chat attachments from storage. Throws if S3 refuses any of them, so the caller can say how
 * many were left (a missing object is not an error in S3).
 */
export async function deleteChatObjects(
  keys: string[],
  client?: Pick<S3Client, "send">
): Promise<void> {
  return deleteBucketObjects(CHAT_FILES_BUCKET, keys, client);
}

/** Deletes objects by key from one of our buckets, with the same failure rule as `deleteChatObjects`. */
export async function deleteBucketObjects(
  bucket: string,
  keys: string[],
  client: Pick<S3Client, "send"> = new S3Client({
    region: process.env.AWS_REGION,
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ || process.env.AWS_ACCESS_KEY_ID || "",
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || "",
    },
  })
): Promise<void> {
  const usable = usableKeys(keys);
  for (let i = 0; i < usable.length; i += BATCH) {
    const result = await client.send(
      new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: { Objects: usable.slice(i, i + BATCH).map((Key) => ({ Key })), Quiet: true },
      })
    );
    if (result.Errors?.length) {
      throw new Error(`S3 could not delete ${result.Errors.length} objects (first: ${result.Errors[0].Code})`);
    }
  }
}
