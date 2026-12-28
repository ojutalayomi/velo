/**
 * Single source of truth for "is this media URL an image?" — used by the explore UI
 * and, as a Mongo-compatible regex, by /api/explore for server-side photo/video filtering.
 */
const IMAGE_EXTENSIONS = "png|jpe?g|gif|webp|bmp|svg|tiff?|avif";
const IMAGE_HOSTS =
  "images\\.unsplash\\.com|i\\.imgur\\.com|cdn\\.pixabay\\.com|lh[0-9]+\\.googleusercontent\\.com|pbs\\.twimg\\.com";

/** Regex source (PCRE + JS compatible) matching image URLs. */
export const IMAGE_URL_PATTERN = `(^[^?#]*\\.(${IMAGE_EXTENSIONS})([-_]\\w+)?([?#].*)?$)|(^https?://(${IMAGE_HOSTS}))`;

const IMAGE_URL_RE = new RegExp(IMAGE_URL_PATTERN, "i");

export function isImageUrl(url: string): boolean {
  return IMAGE_URL_RE.test(url);
}

const AUDIO_EXTENSIONS = /\.(mp3|wav|ogg|oga|m4a|aac|flac)$/i;

/** True for a link to an audio file, judged by its extension (posts store no media type). */
export function isAudioUrl(url: string): boolean {
  return AUDIO_EXTENSIONS.test(url.split("?")[0].split("#")[0]);
}

export type MediaKind = "image" | "video";

/**
 * What a post leads with, stored on it as `MediaKind` (the socket server sets it when the post is
 * made; keep its copy in `velo-socket/src/lib/mediaKind.ts` in step). Not an image means video,
 * which is how the explore videos tab has always treated it. No media, no kind.
 */
export function mediaKindOf(media: readonly unknown[] | null | undefined): MediaKind | undefined {
  const first = media?.[0];
  if (typeof first !== "string" || first === "") return undefined;
  return isImageUrl(first) ? "image" : "video";
}
