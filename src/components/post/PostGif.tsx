/* eslint-disable @next/next/no-img-element */
import { isKlipyUrl } from "@/lib/klipy";
import type { PostGif as PostGifData } from "@/lib/types/type";
import { cn } from "@/lib/utils";

/**
 * A GIF or sticker on a post, loaded straight from KLIPY (its terms: no copies, no rewritten URLs).
 * Anything that isn't a KLIPY link is not drawn.
 */
export function PostGif({ gif, className }: { gif: PostGifData; className?: string }) {
  if (!isKlipyUrl(gif.url)) return null;
  const sticker = gif.kind === "stickers";
  const max = sticker ? 200 : 360;
  const ratio = gif.width && gif.height ? gif.width / gif.height : undefined;

  return (
    <div className={cn("relative", className)} style={{ width: max, maxWidth: "100%" }}>
      <img
        src={gif.url}
        alt={gif.title || (sticker ? "Sticker" : "GIF")}
        loading="lazy"
        decoding="async"
        width={gif.width}
        height={gif.height}
        className="block h-auto w-full rounded-xl"
        style={ratio ? { aspectRatio: String(ratio) } : undefined}
      />
      {!sticker && (
        <span className="absolute bottom-1.5 left-1.5 rounded bg-black/55 px-1 text-[9px] font-semibold tracking-wide text-white">
          GIF · KLIPY
        </span>
      )}
    </div>
  );
}
