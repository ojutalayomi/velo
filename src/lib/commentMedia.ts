/**
 * What a comment may carry as media: a few photos or videos. Stricter than a post (no audio, no
 * documents), and every type is one `/api/upload` will sign, so a file that passes here is not
 * refused after the person has waited for the upload.
 */
export const MAX_COMMENT_MEDIA = 4;
export const MAX_COMMENT_MEDIA_BYTES = 10 * 1024 * 1024;

const IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/heic",
  "image/heif",
];
const VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];
export const COMMENT_MEDIA_TYPES = [...IMAGE_TYPES, ...VIDEO_TYPES];

/** For the file input's `accept`. */
export const COMMENT_MEDIA_ACCEPT = COMMENT_MEDIA_TYPES.join(",");

export const isCommentVideo = (file: { type: string }) => file.type.startsWith("video/");

const IMAGE_EXTENSIONS = /\.(jpe?g|png|gif|webp|avif|heic|heif)$/i;
const VIDEO_EXTENSIONS = /\.(mp4|m4v|webm|mov)$/i;

export type CommentMediaItem = { url: string; kind: "image" | "video" };

/**
 * Whether a link on a comment is a photo or a video, judged by its extension (posts store no media
 * type; the upload route always ends the object key with the extension for the file's type).
 * Anything that isn't an https link to one of those, such as audio or a relative path, is null.
 */
export function commentMediaKind(url: string): CommentMediaItem["kind"] | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (IMAGE_EXTENSIONS.test(parsed.pathname)) return "image";
  if (VIDEO_EXTENSIONS.test(parsed.pathname)) return "video";
  return null;
}

/** The comment's `Image` links that can be shown, in order, up to what a comment may carry. */
export function commentMediaItems(urls: readonly string[] | null | undefined): CommentMediaItem[] {
  const items: CommentMediaItem[] = [];
  for (const url of urls ?? []) {
    const kind = typeof url === "string" ? commentMediaKind(url) : null;
    if (kind) items.push({ url, kind });
    if (items.length === MAX_COMMENT_MEDIA) break;
  }
  return items;
}

const sizeLabel = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;

/**
 * Which of `incoming` can join the `existing` files, and what to tell the person about the rest.
 * Files are taken in order until the limit is reached.
 */
export function pickCommentMedia(
  existing: { name: string; size: number; type: string }[],
  incoming: File[]
): { accepted: File[]; problems: string[] } {
  const accepted: File[] = [];
  const problems: string[] = [];
  let count = existing.length;
  let overLimit = false;
  for (const file of incoming) {
    if (!COMMENT_MEDIA_TYPES.includes(file.type)) {
      problems.push(`${file.name} isn't a photo or video that can be added to a comment.`);
    } else if (file.size > MAX_COMMENT_MEDIA_BYTES) {
      problems.push(
        `${file.name} is too large. The limit is ${sizeLabel(MAX_COMMENT_MEDIA_BYTES)}.`
      );
    } else if (count >= MAX_COMMENT_MEDIA) {
      overLimit = true;
    } else {
      accepted.push(file);
      count++;
    }
  }
  if (overLimit) problems.push(`A comment can have up to ${MAX_COMMENT_MEDIA} photos or videos.`);
  return { accepted, problems };
}
