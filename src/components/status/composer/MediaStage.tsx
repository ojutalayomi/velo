/* eslint-disable @next/next/no-img-element */
"use client";

import { Camera, ImagePlus, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export type PreviewItem = { file: File; url: string };

export const isVideo = (file: File) => file.type.startsWith("video/");

function PickerTile({
  icon: Icon,
  label,
  name,
  onClick,
  className,
}: {
  icon: LucideIcon;
  label: string;
  name: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={name}
      className={cn("group flex flex-col items-center gap-2 text-sm text-white outline-hidden", className)}
    >
      <span className="flex size-20 items-center justify-center rounded-full bg-white/10 ring-1 ring-white/15 transition group-hover:bg-white/15 group-focus-visible:ring-2 group-focus-visible:ring-white/70 group-active:scale-95">
        <Icon className="size-8" />
      </span>
      {label}
    </button>
  );
}

/**
 * The middle of the screen for a photo or video status: the one in focus, as large as it fits, or
 * (with nothing chosen yet) the way to choose: the gallery, and the camera on touch devices.
 */
export function MediaStage({
  current,
  onGallery,
  onCamera,
  max,
  maxMegabytes,
}: {
  current: PreviewItem | undefined;
  onGallery: () => void;
  onCamera: () => void;
  max: number;
  maxMegabytes: number;
}) {
  if (current) {
    return (
      <div className="relative mx-2 min-h-0 flex-1 overflow-hidden rounded-2xl bg-zinc-900">
        {isVideo(current.file) ? (
          <video key={current.url} src={current.url} controls playsInline className="size-full object-contain" />
        ) : (
          <img key={current.url} src={current.url} alt="" className="size-full object-contain" />
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-6 px-6 text-center">
      <div className="flex gap-8">
        <PickerTile icon={ImagePlus} label="Gallery" name="Choose from gallery" onClick={onGallery} />
        {/* The camera only makes sense where there is one to open: touch devices. */}
        <PickerTile
          icon={Camera}
          label="Camera"
          name="Open camera"
          onClick={onCamera}
          className="hidden pointer-coarse:flex"
        />
      </div>
      <div className="space-y-1">
        <p className="font-semibold text-white">Add photos or videos</p>
        <p className="text-sm text-white/60">
          Up to {max}, {maxMegabytes} MB each. Visible for 24 hours.
        </p>
      </div>
    </div>
  );
}
MediaStage.displayName = "MediaStage";
