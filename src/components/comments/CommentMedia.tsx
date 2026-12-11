"use client";

import { ImagePlus, Loader2, X } from "lucide-react";
import { useRef } from "react";

import type { StagedMedia } from "@/hooks/useCommentComposer";
import { COMMENT_MEDIA_ACCEPT, isCommentVideo } from "@/lib/commentMedia";
import { cn } from "@/lib/utils";

/** The button that opens the file picker for a comment's photos and videos. */
export function CommentMediaButton({
  onPick,
  disabled,
  className,
  iconClassName,
}: {
  onPick: (files: File[]) => void;
  disabled?: boolean;
  className?: string;
  iconClassName?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        accept={COMMENT_MEDIA_ACCEPT}
        className="hidden"
        aria-label="Choose photos or videos"
        onChange={(event) => {
          onPick(Array.from(event.target.files ?? []));
          event.target.value = ""; // the same file can be chosen again
        }}
      />
      <button
        type="button"
        aria-label="Add photos or videos"
        disabled={disabled}
        onClick={(event) => {
          // A signed-out visitor's click is turned into a sign-in prompt higher up; don't also open the files.
          if (event.defaultPrevented) return;
          input.current?.click();
        }}
        className={cn("shrink-0 disabled:opacity-40", className)}
      >
        <ImagePlus className={cn("size-4", iconClassName)} />
      </button>
    </>
  );
}

/** The chosen photos and videos, each with a remove button; dimmed while they upload. */
export function CommentMediaStrip({
  items,
  uploading,
  onRemove,
  className,
}: {
  items: StagedMedia[];
  uploading: boolean;
  onRemove: (id: string) => void;
  className?: string;
}) {
  if (!items.length) return null;
  return (
    <ul className={cn("flex flex-wrap gap-2", className)} aria-label="Attached media">
      {items.map((item) => (
        <li
          key={item.id}
          className="relative size-16 overflow-hidden rounded-lg border bg-muted dark:border-zinc-700"
        >
          {isCommentVideo(item.file) ? (
            <video
              src={item.url}
              muted
              playsInline
              preload="metadata"
              className="size-full object-cover"
            />
          ) : (
            // A local preview of a file that has not been uploaded yet, so next/image has nothing to optimise.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.url} alt={item.file.name} className="size-full object-cover" />
          )}
          {uploading ? (
            <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-white">
              <Loader2 className="size-5 animate-spin" aria-label="Uploading" />
            </span>
          ) : (
            <button
              type="button"
              aria-label={`Remove ${item.file.name}`}
              onClick={() => onRemove(item.id)}
              className="absolute right-0.5 top-0.5 flex size-5 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
            >
              <X className="size-3" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
