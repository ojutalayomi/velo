import { BUCKETNAME, S3UploadBody, s3ObjectUrl } from "@/lib/types/s3";
import type { StatusCreateItem } from "@/lib/types/status";

/**
 * Photos and videos go to S3 a few at a time: ten parallel uploads of up to 10 MB each can swamp a
 * phone's connection, and a dropped connection shows up as the browser's bare "Failed to fetch".
 */
export const UPLOAD_CONCURRENCY = 3;
const ATTEMPTS = 2;
const RETRY_DELAY_MS = 800;

/** `fetch` rejects (with a `TypeError`) only when no answer came back at all: offline, dropped, blocked. */
export const isNetworkFailure = (error: unknown) => error instanceof TypeError;

/** What to tell the person instead of the browser's own wording ("Failed to fetch", "Load failed"). */
export function statusErrorMessage(error: unknown, fallback = "Could not post your status") {
  if (isNetworkFailure(error)) return "Couldn't reach OyaGist. Check your connection and try again.";
  return (error as Error | undefined)?.message || fallback;
}

async function sendWithRetry(send: () => Promise<Response>): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await send();
    } catch (error) {
      if (!isNetworkFailure(error) || attempt >= ATTEMPTS) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS * attempt));
    }
  }
}

/**
 * The file's bytes, read now. Sending the `File` itself makes the browser read it from the device
 * while it uploads; on phones a file from the camera or a cloud gallery can change or disappear
 * by then, and the upload dies with a bare network error. Read up front, a file that can no longer
 * be read says so, and the upload no longer depends on the device's copy.
 */
async function readFile(file: File): Promise<Blob> {
  if (typeof file.arrayBuffer !== "function") return file;
  try {
    return new Blob([await file.arrayBuffer()], { type: file.type });
  } catch {
    throw new Error(`Couldn't read ${file.name}. Choose it again.`);
  }
}

/** Sends one file to S3 and returns where it ended up. */
export async function uploadStatusFile(file: File): Promise<StatusCreateItem> {
  const body = await readFile(file);

  let presign: Response;
  try {
    presign = await sendWithRetry(() =>
      fetch("/api/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: S3UploadBody({
          filename: file.name,
          contentType: file.type,
          bucketName: BUCKETNAME.ARTICLE,
        }),
      })
    );
  } catch (error) {
    console.error("Status upload: could not reach /api/upload", error);
    throw error;
  }
  if (!presign.ok) throw new Error(`Failed to prepare ${file.name}`);
  const { url, fields } = await presign.json();

  const formData = new FormData();
  Object.keys(fields).forEach((key) => formData.append(key, fields[key]));
  formData.append("file", body, file.name);

  let upload: Response;
  try {
    upload = await sendWithRetry(() => fetch(url, { method: "POST", body: formData }));
  } catch (error) {
    // The browser gives no reason for a refused cross-origin upload, so leave a trail for debugging.
    console.error("Status upload: S3 did not answer", { name: file.name, type: file.type, size: file.size }, error);
    if (isNetworkFailure(error)) {
      throw new Error(`Couldn't upload ${file.name}. Check your connection and try again.`);
    }
    throw error;
  }
  if (!upload.ok) throw new Error(`Failed to upload ${file.name}`);

  return {
    mediaUrl: s3ObjectUrl(url, fields.key),
    mediaKey: fields.key as string,
    mediaType: file.type.startsWith("video/")
      ? "video"
      : file.type.startsWith("audio/")
        ? "audio"
        : "image",
  };
}

/**
 * Uploads every file, `UPLOAD_CONCURRENCY` at a time, in order. All or nothing: the first failure
 * stops anything not yet started and is the error thrown.
 */
export async function uploadStatusFiles(files: File[]): Promise<StatusCreateItem[]> {
  const results: StatusCreateItem[] = new Array(files.length);
  let next = 0;
  let failed = false;

  const worker = async () => {
    while (!failed && next < files.length) {
      const index = next++;
      try {
        results[index] = await uploadStatusFile(files[index]);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(UPLOAD_CONCURRENCY, files.length) }, worker));
  return results;
}
