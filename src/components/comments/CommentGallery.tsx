"use client";

import { ImageOff } from "lucide-react";
import Image from "next/image";
import { useState } from "react";

import { type CommentMediaItem, commentMediaItems } from "@/lib/commentMedia";
import { cn } from "@/lib/utils";

/** A lone photo or video keeps its own shape, within limits, so a panorama or a screenshot isn't cropped to a square. */
const clampRatio = (ratio: number) => Math.min(1.91, Math.max(0.8, ratio));
const DEFAULT_RATIO = 4 / 3;

function Tile({ item, index, total }: { item: CommentMediaItem; index: number; total: number }) {
  const single = total === 1;
  const [ratio, setRatio] = useState(DEFAULT_RATIO);
  const [failed, setFailed] = useState(false);
  const noun = item.kind === "image" ? "photo" : "video";
  const label = single ? noun : `${noun} ${index + 1} of ${total}`;
  const learn = (width: number, height: number) => {
    if (width && height) setRatio(clampRatio(width / height));
  };

  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-xl border bg-muted dark:border-zinc-700",
        !single && "aspect-square"
      )}
      style={single ? { aspectRatio: String(ratio) } : undefined}
    >
      {failed ? (
        // Some formats (HEIC outside Safari, MOV in Chrome) are accepted for upload but not shown by every browser.
        <a
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex size-full flex-col items-center justify-center gap-1 p-2 text-center text-xs text-muted-foreground hover:text-foreground"
        >
          <ImageOff className="size-5" aria-hidden />
          <span>Can&apos;t show this {noun} here. Open it</span>
        </a>
      ) : item.kind === "image" ? (
        <a
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open ${label}`}
          className="block size-full"
        >
          <Image
            src={item.url}
            alt=""
            fill
            sizes={single ? "288px" : "160px"}
            draggable={false}
            className="object-cover"
            onLoad={(event) =>
              learn(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)
            }
            onError={() => setFailed(true)}
          />
        </a>
      ) : (
        // Only the first bytes are fetched until it is played; a clip can be 10 MB.
        <video
          src={item.url}
          controls
          playsInline
          preload="metadata"
          aria-label={label}
          className="size-full bg-black object-contain"
          onLoadedMetadata={(event) =>
            learn(event.currentTarget.videoWidth, event.currentTarget.videoHeight)
          }
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}

/** The photos and videos attached to a comment. Renders nothing when none of the links can be shown. */
export function CommentGallery({
  urls,
  className,
}: {
  urls: readonly string[] | null | undefined;
  className?: string;
}) {
  const items = commentMediaItems(urls);
  if (!items.length) return null;
  return (
    <div
      role="group"
      aria-label="Photos and videos"
      className={cn(
        "grid gap-1",
        items.length === 1 ? "max-w-72" : "max-w-80 grid-cols-2",
        className
      )}
    >
      {items.map((item, index) => (
        <Tile key={item.url} item={item} index={index} total={items.length} />
      ))}
    </div>
  );
}
