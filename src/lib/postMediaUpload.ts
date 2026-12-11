import { BUCKETNAME, S3UploadBody, s3ObjectUrl } from "@/lib/types/s3";

/** Uploads one file to the post media bucket through a presigned POST and returns its public URL. */
async function uploadOne(file: File): Promise<string> {
  const signed = await fetch("/api/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: S3UploadBody({ filename: file.name, contentType: file.type, bucketName: BUCKETNAME.ARTICLE }),
  });
  if (!signed.ok) throw new Error(`Couldn't upload ${file.name}.`);
  const { url, fields } = (await signed.json()) as { url: string; fields: Record<string, string> };

  const form = new FormData();
  for (const key in fields) form.append(key, fields[key]);
  form.append("file", file);
  const stored = await fetch(url, { method: "POST", body: form });
  if (!stored.ok) throw new Error(`Couldn't upload ${file.name}.`);
  return s3ObjectUrl(url, fields.key);
}

/** Uploads the files in parallel. Rejects if any one fails, so nothing is posted half-attached. */
export const uploadPostMedia = (files: File[]): Promise<string[]> => Promise.all(files.map(uploadOne));
