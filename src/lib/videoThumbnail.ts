import { uploadPostMedia } from "@/lib/postMediaUpload";

/**
 * A small still picture of a video, made in the browser when the video is picked, so lists can show
 * an <img> where they would otherwise need a real <video>. It is always optional: whatever goes
 * wrong here gives no thumbnail, never an error, and the post goes out without one.
 */

/** Longest side of the picture, in pixels: enough for the largest explore tile. */
export const THUMBNAIL_MAX_SIDE = 640;
const JPEG_QUALITY = 0.75;
/** The very first frame is often black, so look a little way in. */
const FRAME_AT_SECONDS = 1;
/** Some phones never load a video that isn't playing (low power mode), so don't wait for ever. */
const GRAB_TIMEOUT_MS = 8_000;
/** How long a post may be held up for its thumbnail: grabbing and uploading together. */
const TOTAL_TIMEOUT_MS = 15_000;

/** The width and height to draw at: same shape, never enlarged. */
export function thumbnailSize(width: number, height: number, max = THUMBNAIL_MAX_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Where to take the frame. A recording made in the browser can report an endless duration. */
export function frameTime(duration: number): number {
  return duration > 0 ? Math.min(FRAME_AT_SECONDS, duration / 2) : 0;
}

function grabFrame(file: File): Promise<File | null> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    let url = "";
    let done = false;
    const finish = (result: File | null) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      // Lets go of the decoder and the file.
      video.removeAttribute("src");
      video.load();
      if (url) URL.revokeObjectURL(url);
      resolve(result);
    };
    const timer = window.setTimeout(() => finish(null), GRAB_TIMEOUT_MS);

    const draw = () => {
      try {
        // No size means the browser can play the sound but not the picture.
        if (!video.videoWidth || !video.videoHeight) return finish(null);
        const canvas = document.createElement("canvas");
        Object.assign(canvas, thumbnailSize(video.videoWidth, video.videoHeight));
        const context = canvas.getContext("2d");
        if (!context) return finish(null);
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) =>
            finish(blob?.type === "image/jpeg" ? new File([blob], "thumbnail.jpg", { type: "image/jpeg" }) : null),
          "image/jpeg",
          JPEG_QUALITY
        );
      } catch {
        finish(null);
      }
    };

    try {
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";
      video.onerror = () => finish(null);
      video.onloadeddata = () => {
        video.onloadeddata = null;
        const time = frameTime(video.duration);
        if (time === 0) return draw();
        video.onseeked = draw;
        video.currentTime = time;
      };
      url = URL.createObjectURL(file);
      video.src = url;
      video.load();
    } catch {
      finish(null);
    }
  });
}

const grabbed = new WeakMap<File, Promise<File | null>>();

/**
 * The thumbnail of a video file, or null when it has none (not a video, or it couldn't be made).
 * Remembered per file: call it when the video is picked and it is ready by the time it is posted.
 */
export function videoThumbnail(file: File | undefined): Promise<File | null> {
  if (!file?.type.startsWith("video/")) return Promise.resolve(null);
  let result = grabbed.get(file);
  if (!result) {
    result = grabFrame(file);
    grabbed.set(file, result);
  }
  return result;
}

/** Makes and uploads the thumbnail of a video. Never rejects; undefined means post without one. */
export async function uploadVideoThumbnail(file: File | undefined): Promise<string | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const upload = async () => {
    const thumbnail = await videoThumbnail(file);
    return thumbnail ? (await uploadPostMedia([thumbnail]))[0] : undefined;
  };
  try {
    return await Promise.race([
      upload(),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), TOTAL_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}
