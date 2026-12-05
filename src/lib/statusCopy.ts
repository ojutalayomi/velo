import { CopyObjectCommand, DeleteObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { ObjectId } from "mongodb";

import { BUCKETNAME, s3ObjectUrl } from "@/lib/types/s3";

const s3 = new S3Client({
  region: process.env.AWS_REGION,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ || "",
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || "",
  },
});

/**
 * Gives a status its own copy of a file that lives somewhere else (a chat attachment, a post's
 * video). A status is cleaned up together with its files when it expires, so it must never point at
 * the original: that would delete it from the chat or the post too.
 */
export async function copyIntoStatusBucket(
  source: { bucket: string; key: string },
  name: string
): Promise<{ mediaKey: string; mediaUrl: string }> {
  const mediaKey = `status-forward/${new ObjectId().toHexString()}-${name}`;
  await s3.send(
    new CopyObjectCommand({
      Bucket: BUCKETNAME.ARTICLE,
      Key: mediaKey,
      CopySource: `${source.bucket}/${source.key.split("/").map(encodeURIComponent).join("/")}`,
    })
  );
  return { mediaKey, mediaUrl: s3ObjectUrl(`https://${BUCKETNAME.ARTICLE}.s3.amazonaws.com/`, mediaKey) };
}

/** Best effort: takes back copies made for a status that then could not be created. */
export async function discardStatusCopies(keys: string[]): Promise<void> {
  await Promise.all(
    keys.map((Key) =>
      s3.send(new DeleteObjectCommand({ Bucket: BUCKETNAME.ARTICLE, Key })).catch((error) => {
        console.error("[statusCopy] could not remove an unused copy:", error);
      })
    )
  );
}
