"use client";

import { Aperture, Images, Loader2, SwitchCamera, X } from "lucide-react";
import { type ChangeEvent, useRef, useState } from "react";

import { SheetIconButton } from "@/components/ui/fullscreen-sheet";
import { ScreenDialog } from "@/components/ui/screen-dialog";
import { useCamera } from "@/hooks/useCamera";
import { snapPhoto } from "@/lib/cameraPhoto";
import { cn } from "@/lib/utils";

interface CameraCaptureProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Gets the photo just taken, or the files chosen instead. The camera has closed by then. */
  onFiles: (files: File[]) => void;
}

/**
 * The app's camera: take a photo, or upload one from the same screen. Used by chats, statuses and
 * posts, which show the result in their own preview. Render it inside the dialog it is opened from,
 * or tapping it counts as tapping outside that dialog and closes it.
 */
export function CameraCapture({ open, onOpenChange, onFiles }: CameraCaptureProps) {
  return (
    <ScreenDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Camera"
      dark
      className="h-[min(44rem,90vh)] max-w-2xl"
    >
      {/* Mounted only while open, so the camera is never left on. */}
      {open && (
        <CameraView
          onClose={() => onOpenChange(false)}
          onFiles={(files) => {
            onOpenChange(false);
            onFiles(files);
          }}
        />
      )}
    </ScreenDialog>
  );
}

function CameraView({ onClose, onFiles }: { onClose: () => void; onFiles: (files: File[]) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const phoneCameraRef = useRef<HTMLInputElement>(null);
  const { state, mirrored, flip, retry, canFlip } = useCamera(videoRef);
  const [snapping, setSnapping] = useState(false);
  const ready = state.status === "ready";

  const snap = async () => {
    if (!videoRef.current || snapping) return;
    setSnapping(true);
    const photo = await snapPhoto(videoRef.current);
    if (photo) onFiles([photo]);
    else setSnapping(false);
  };
  const picked = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = ""; // so choosing the same file again still counts
    if (files.length) onFiles(files);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-black text-white">
      <input
        ref={uploadRef}
        type="file"
        accept="image/*,video/*"
        multiple
        aria-label="Upload photos or videos"
        className="hidden"
        onChange={picked}
      />
      <input
        ref={phoneCameraRef}
        type="file"
        accept="image/*,video/*"
        capture="environment"
        aria-label="Take a photo or video"
        className="hidden"
        onChange={picked}
      />

      <header className="flex shrink-0 items-center justify-between px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <SheetIconButton aria-label="Close camera" onClick={onClose}>
          <X className="size-5" />
        </SheetIconButton>
        {/* The phone's own camera app: video, flash and zoom. */}
        <button
          type="button"
          onClick={() => phoneCameraRef.current?.click()}
          className="hidden min-h-11 items-center gap-2 rounded-full px-4 text-sm font-medium hover:bg-white/15 pointer-coarse:flex"
        >
          <Aperture className="size-5" />
          Phone camera
        </button>
      </header>

      <div className="relative min-h-0 flex-1">
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className={cn(
            "absolute inset-0 size-full object-contain",
            mirrored && "-scale-x-100",
            !ready && "invisible"
          )}
        />
        {state.status === "starting" && (
          <div role="status" className="absolute inset-0 flex items-center justify-center">
            <Loader2 className="size-8 animate-spin text-white/70" />
            <span className="sr-only">Starting the camera</span>
          </div>
        )}
        {state.status === "error" && (
          <div
            role="alert"
            className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-8 text-center"
          >
            <p className="max-w-sm text-sm text-white/80">{state.message}</p>
            <button
              type="button"
              onClick={retry}
              className="min-h-11 rounded-full bg-white/15 px-5 text-sm font-medium hover:bg-white/25"
            >
              Try again
            </button>
          </div>
        )}
      </div>

      <footer className="grid shrink-0 grid-cols-3 items-center px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">
        <button
          type="button"
          onClick={() => uploadRef.current?.click()}
          className="flex min-h-11 flex-col items-center gap-1 justify-self-start rounded-xl px-4 py-1 text-xs hover:bg-white/15"
        >
          <Images className="size-6" />
          Upload
        </button>
        <button
          type="button"
          aria-label="Take photo"
          disabled={!ready || snapping}
          onClick={() => void snap()}
          className="flex size-18 items-center justify-center justify-self-center rounded-full border-4 border-white p-1 outline-hidden transition-transform focus-visible:ring-2 focus-visible:ring-brand active:scale-95 disabled:opacity-40"
        >
          <span className="size-full rounded-full bg-white" />
        </button>
        {canFlip && (
          <SheetIconButton
            aria-label="Switch camera"
            disabled={!ready}
            onClick={flip}
            className="mr-2 justify-self-end"
          >
            <SwitchCamera className="size-6" />
          </SheetIconButton>
        )}
      </footer>
    </div>
  );
}
