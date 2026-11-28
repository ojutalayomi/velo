import { BUCKETNAME } from "@/lib/types/s3";

/**
 * Rules for `POST /api/upload`, which hands out presigned S3 POSTs. Every choice that ends up in the
 * signed policy (bucket, content type, object key, size) is decided here, never copied from the client.
 */

const MB = 1024 * 1024;

/** Allowed content types and the file extensions each may carry; the first extension is the default. */
const IMAGE_TYPES: Record<string, string[]> = {
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/gif": ["gif"],
  "image/webp": ["webp"],
  "image/avif": ["avif"],
  "image/heic": ["heic"],
  "image/heif": ["heif"],
};
// SVG is deliberately absent: served from our bucket it runs script in the viewer's browser.

const VIDEO_TYPES: Record<string, string[]> = {
  "video/mp4": ["mp4", "m4v"],
  "video/webm": ["webm"],
  "video/quicktime": ["mov"],
};

const AUDIO_TYPES: Record<string, string[]> = {
  "audio/mpeg": ["mp3"],
  "audio/mp3": ["mp3"],
  "audio/mp4": ["m4a", "mp4"],
  "audio/x-m4a": ["m4a"],
  "audio/m4a": ["m4a"],
  "audio/aac": ["aac"],
  "audio/wav": ["wav"],
  "audio/x-wav": ["wav"],
  "audio/wave": ["wav"],
  "audio/ogg": ["ogg", "oga"],
  "audio/opus": ["ogg", "opus"],
  "audio/webm": ["webm"],
  "audio/flac": ["flac"],
  "audio/x-flac": ["flac"],
};

const TYPES_BY_BUCKET: Record<BUCKETNAME, Record<string, string[]>> = {
  [BUCKETNAME.PROFILE]: IMAGE_TYPES,
  [BUCKETNAME.BANNER]: IMAGE_TYPES,
  [BUCKETNAME.ARTICLE]: { ...IMAGE_TYPES, ...VIDEO_TYPES, ...AUDIO_TYPES },
};

/** Signed-in users keep the old 10 MB cap. */
export const MAX_UPLOAD_BYTES = 10 * MB;
/** Signup has to upload an avatar before an account exists, so that one path is public and small. */
export const MAX_ANONYMOUS_UPLOAD_BYTES = 2 * MB;

const OBJECT_ID = /^[0-9a-f]{24}$/i;
const MAX_FILENAME_LENGTH = 255;
const MAX_SLUG_LENGTH = 40;

export type UploadPlan =
  | { ok: false; status: 400 | 401 | 403 | 415; error: string }
  | { ok: true; bucket: BUCKETNAME; contentType: string; key: string; maxBytes: number };

export type UploadPlanOptions = {
  /** Whether the request carries a valid session. */
  authenticated: boolean;
  /**
   * The signed-in user. Their id becomes part of the object key (`2026/11/28/<id>/photo-ab12.png`),
   * which is how the socket server later proves who may delete the file.
   */
  userId?: string;
  /** `YYYY/MM/DD`, the folder the object goes in. */
  datePrefix: string;
  /** Unique, URL-safe suffix for the object name. */
  random: string;
};

const isBucket = (value: unknown): value is BUCKETNAME =>
  typeof value === "string" && (Object.values(BUCKETNAME) as string[]).includes(value);

/** `audio/webm;codecs=opus` and `Audio/WebM` both become `audio/webm`. */
export function normalizeContentType(value: unknown): string {
  return typeof value === "string" ? value.split(";")[0].trim().toLowerCase() : "";
}

/** A safe, short stand-in for the client's file name: letters, digits, `_` and `-` only. */
export function safeFileStem(filename: string): string {
  const base = filename.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const slug = stem
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/g, "");
  return slug || "file";
}

function extensionFor(filename: string, allowed: string[]): string {
  const base = filename.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  const given = dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
  return allowed.includes(given) ? given : allowed[0];
}

/**
 * Decides whether a presign request is acceptable and, if so, exactly what the signed policy may
 * contain. The object key ends in the extension (`2026/11/28/photo-ab12cd34.png`) so the app's
 * extension-based media detection (images, audio) works on it.
 */
export function planUpload(body: unknown, options: UploadPlanOptions): UploadPlan {
  const input = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  if (!input) return { ok: false, status: 400, error: "Invalid request" };

  const { filename, bucketName } = input;
  if (typeof filename !== "string" || !filename || filename.length > MAX_FILENAME_LENGTH) {
    return { ok: false, status: 400, error: "A valid filename is required" };
  }
  if (!isBucket(bucketName)) {
    return { ok: false, status: 400, error: "Unknown bucket" };
  }

  // The only upload that may happen without an account is the signup profile picture.
  if (!options.authenticated && bucketName !== BUCKETNAME.PROFILE) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  const contentType = normalizeContentType(input.contentType);
  const extensions = TYPES_BY_BUCKET[bucketName][contentType];
  if (!contentType || !extensions) {
    return { ok: false, status: 415, error: "This file type is not allowed" };
  }

  const ext = extensionFor(filename, extensions);
  const owner = options.authenticated && options.userId && OBJECT_ID.test(options.userId) ? `${options.userId}/` : "";
  return {
    ok: true,
    bucket: bucketName,
    contentType,
    key: `${options.datePrefix}/${owner}${safeFileStem(filename)}-${options.random}.${ext}`,
    maxBytes: options.authenticated ? MAX_UPLOAD_BYTES : MAX_ANONYMOUS_UPLOAD_BYTES,
  };
}
