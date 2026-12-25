/* eslint-disable @next/next/no-img-element */
"use client";

import { Camera, Plus } from "lucide-react";

import { cn } from "@/lib/utils";

import { isVideo, type PreviewItem } from "./MediaStage";

/** Small pictures of everything chosen, to pick which one the big preview shows, and a way to add more. */
export function MediaTray({
  items,
  active,
  onActive,
  onAdd,
  onCamera,
  max,
}: {
  items: PreviewItem[];
  active: number;
  onActive: (index: number) => void;
  onAdd: () => void;
  onCamera: () => void;
  max: number;
}) {
  return (
    <ul className="no-scrollbar flex gap-2 overflow-x-auto px-1 py-1" aria-label="Selected media">
      {items.map((item, index) => (
        <li key={`${item.file.name}-${item.file.lastModified}-${index}`} className="shrink-0">
          <button
            type="button"
            onClick={() => onActive(index)}
            aria-label={`Show ${item.file.name}`}
            aria-current={index === active}
            className={cn(
              "block size-12 overflow-hidden rounded-lg outline-hidden ring-2 ring-offset-2 ring-offset-zinc-950 transition focus-visible:ring-white/70",
              index === active ? "ring-white" : "opacity-60 ring-transparent hover:opacity-100"
            )}
          >
            {isVideo(item.file) ? (
              <video src={item.url} className="size-full object-cover" muted playsInline />
            ) : (
              <img src={item.url} alt="" className="size-full object-cover" />
            )}
          </button>
        </li>
      ))}
      {items.length < max &&
        [
          { label: "Add more media", icon: Plus, onClick: onAdd },
          { label: "Take another photo", icon: Camera, onClick: onCamera },
        ].map(({ label, icon: Icon, onClick }) => (
          <li key={label} className="shrink-0">
            <button
              type="button"
              onClick={onClick}
              aria-label={label}
              className="flex size-12 items-center justify-center rounded-lg border border-dashed border-white/40 text-white/80 outline-hidden transition-colors hover:border-white hover:text-white focus-visible:ring-2 focus-visible:ring-white/70"
            >
              <Icon className="size-5" />
            </button>
          </li>
        ))}
    </ul>
  );
}
MediaTray.displayName = "MediaTray";
