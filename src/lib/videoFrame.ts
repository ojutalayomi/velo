import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { promisify } from "node:util";

import { frameTime, THUMBNAIL_MAX_SIDE } from "@/lib/videoThumbnail";

/** Server side twin of `videoThumbnail.ts`, for scripts: one frame of a video file as a JPEG, with ffmpeg. */

const run = promisify(execFile);
const TIMEOUT_MS = 60_000;
/** About the browser's 0.75 on ffmpeg's scale, where 2 is best and 31 worst. */
const JPEG_QSCALE = "5";
/** The files are users' uploads: read them only as media, never as a playlist that names other files. */
const UNTRUSTED = ["-protocol_whitelist", "file", "-format_whitelist", "mov,matroska,webm,avi,ogg,mpeg,mpegts,flv,asf"];
/** Square pixels first (as a browser shows it), then fit the longest side without enlarging. */
const SCALE = `scale=iw*sar:ih,setsar=1,scale='min(${THUMBNAIL_MAX_SIDE},iw)':'min(${THUMBNAIL_MAX_SIDE},ih)':force_original_aspect_ratio=decrease`;

/** Rejects with a readable message unless both tools can be run. */
export async function requireFfmpeg(): Promise<void> {
  for (const tool of ["ffmpeg", "ffprobe"]) {
    try {
      await run(tool, ["-version"]);
    } catch {
      throw new Error(`${tool} is not installed or not on your PATH. Install ffmpeg (macOS: brew install ffmpeg) and run this again.`);
    }
  }
}

/** Writes the frame to `output`. False when the file has sound but no picture. */
export async function writeVideoFrame(input: string, output: string): Promise<boolean> {
  const { stdout } = await run(
    "ffprobe",
    ["-v", "error", ...UNTRUSTED, "-show_entries", "stream=codec_type:stream_disposition=attached_pic:format=duration", "-of", "json", input],
    { timeout: TIMEOUT_MS }
  );
  const info = JSON.parse(stdout) as {
    streams?: { codec_type?: string; disposition?: { attached_pic?: number } }[];
    format?: { duration?: string };
  };
  // An album cover is a video stream too, but it isn't a video.
  if (!info.streams?.some((s) => s.codec_type === "video" && !s.disposition?.attached_pic)) return false;

  // A recording made in a browser may not say how long it is, so it may turn out to end before the frame asked for.
  const at = frameTime(Number(info.format?.duration ?? Infinity));
  for (const seconds of at > 0 ? [at, 0] : [0]) {
    await run(
      "ffmpeg",
      ["-nostdin", "-v", "error", "-y", ...UNTRUSTED, "-ss", String(seconds), "-i", input, "-map", "0:V:0", "-frames:v", "1", "-vf", SCALE, "-q:v", JPEG_QSCALE, "-f", "image2", "-c:v", "mjpeg", "-pix_fmt", "yuvj420p", "-map_metadata", "-1", output],
      { timeout: TIMEOUT_MS }
    );
    if ((await stat(output).catch(() => null))?.size) return true;
  }
  throw new Error("ffmpeg found no frame in the video");
}
