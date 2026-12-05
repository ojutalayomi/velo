"use client";

import { Loader2, Send, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { ScreenDialog } from "@/components/ui/screen-dialog";
import { useStatusRoute } from "@/hooks/useStatusRoute";
import { MAX_VOICE_SECONDS, useVoiceRecorder } from "@/hooks/useVoiceRecorder";
import { createStatus } from "@/lib/statusApi";
import {
  DEFAULT_STATUS_BACKGROUND,
  MAX_STATUS_TEXT,
  type StatusBackgroundId,
  statusBackground,
} from "@/lib/statusBackgrounds";
import { toast } from "@/lib/toast";
import { BUCKETNAME, S3UploadBody, s3ObjectUrl } from "@/lib/types/s3";
import type { StatusCreateItem } from "@/lib/types/status";
import { cn } from "@/lib/utils";
import { voiceNoteSeconds } from "@/lib/voiceNote";
import { useAppDispatch } from "@/redux/hooks";
import { upsertStatusGroup } from "@/redux/statusSlice";

import { CaptionBar } from "./composer/CaptionBar";
import { MediaInputs } from "./composer/MediaInputs";
import { MediaStage } from "./composer/MediaStage";
import { MediaTray } from "./composer/MediaTray";
import { type Mode, ModeSwitcher } from "./composer/ModeSwitcher";
import { RoundButton } from "./composer/RoundButton";
import { BackgroundSwatches, TextStage } from "./composer/TextStage";
import { VoiceStage } from "./composer/VoiceStage";

export const MAX_STATUS_FILES = 10;
export const MAX_STATUS_FILE_SIZE = 10 * 1024 * 1024;

const previewCache = new Map<File, string>();
function getPreviewUrl(file: File) {
  let url = previewCache.get(file);
  if (!url) {
    url = URL.createObjectURL(file);
    previewCache.set(file, url);
  }
  return url;
}

/** Sends one file to S3 and returns where it ended up. */
async function uploadStatusFile(file: File): Promise<StatusCreateItem> {
  const presign = await fetch("/api/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: S3UploadBody({
      filename: file.name,
      contentType: file.type,
      bucketName: BUCKETNAME.ARTICLE,
    }),
  });
  if (!presign.ok) throw new Error(`Failed to prepare ${file.name}`);
  const { url, fields } = await presign.json();
  const formData = new FormData();
  Object.keys(fields).forEach((key) => formData.append(key, fields[key]));
  formData.append("file", file);
  const upload = await fetch(url, { method: "POST", body: formData });
  if (!upload.ok) throw new Error(`Failed to upload ${file.name}`);
  return {
    mediaUrl: s3ObjectUrl(url, fields.key),
    mediaKey: fields.key as string,
    mediaType: file.type.startsWith("video/")
      ? "video"
      : file.type.startsWith("audio/")
        ? "audio"
        : "image",
  };
}

export const StatusComposer = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const dispatch = useAppDispatch();
  const galleryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<Mode>("media");
  const [files, setFiles] = useState<File[]>([]);
  /** Which of the chosen photos or videos is in the big preview. */
  const [active, setActive] = useState(0);
  const [caption, setCaption] = useState("");
  const [text, setText] = useState("");
  const [background, setBackground] = useState<StatusBackgroundId>(DEFAULT_STATUS_BACKGROUND);
  const voice = useVoiceRecorder();
  const [voiceFile, setVoiceFile] = useState<File | null>(null);
  const [voiceUrl, setVoiceUrl] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);

  // URLs are cached per File and revoked only when the file is removed or the composer
  // unmounts for good (revoking in a useMemo cleanup breaks under StrictMode).
  const previewItems = useMemo(
    () => files.map((file) => ({ file, url: getPreviewUrl(file) })),
    [files]
  );

  useEffect(() => {
    const live = new Set(files);
    previewCache.forEach((url, file) => {
      if (!live.has(file)) {
        URL.revokeObjectURL(url);
        previewCache.delete(file);
      }
    });
  }, [files]);

  const finishVoice = async () => {
    const file = await voice.stop();
    if (!file) return;
    setVoiceFile(file);
    setVoiceUrl(URL.createObjectURL(file));
  };

  // A recording that reaches the limit stops by itself.
  useEffect(() => {
    if (voice.recording && voice.seconds >= MAX_VOICE_SECONDS) void Promise.resolve().then(finishVoice);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice.recording, voice.seconds]);

  useEffect(() => {
    return () => {
      if (voiceUrl) URL.revokeObjectURL(voiceUrl);
    };
  }, [voiceUrl]);

  const startVoice = async () => {
    const error = await voice.start();
    if (error) toast.error(error, { duration: 8000 });
  };

  const discardVoice = () => {
    setVoiceFile(null);
    setVoiceUrl(null);
  };

  const addFiles = (selected: File[]) => {
    const remainingSlots = MAX_STATUS_FILES - files.length;
    if (remainingSlots <= 0) {
      toast.error(`You can share up to ${MAX_STATUS_FILES} status items at once`);
      return;
    }

    const accepted = selected.slice(0, remainingSlots).filter((item) => {
      if (!item.type.startsWith("image/") && !item.type.startsWith("video/")) {
        toast.error(`${item.name} is not an image or video`);
        return false;
      }
      if (item.size > MAX_STATUS_FILE_SIZE) {
        toast.error(`${item.name} must be ${MAX_STATUS_FILE_SIZE / 1024 / 1024}MB or less`);
        return false;
      }
      return true;
    });

    if (selected.length > remainingSlots) {
      toast.warning(
        `Only ${remainingSlots} more status item${remainingSlots === 1 ? "" : "s"} can be added`
      );
    }

    if (accepted.length) {
      // Show what was just added.
      setActive(files.length);
      setFiles([...files, ...accepted]);
    }
  };

  const removeFile = (index: number) => {
    setFiles((current) => current.filter((_, itemIndex) => itemIndex !== index));
    setActive((current) => Math.max(0, Math.min(current, files.length - 2)));
  };

  const resetComposer = () => {
    setFiles([]);
    setActive(0);
    setCaption("");
    setText("");
    setBackground(DEFAULT_STATUS_BACKGROUND);
    setTab("media");
    if (voice.recording) voice.cancel();
    discardVoice();
  };

  const canShare =
    !posting &&
    (tab === "media"
      ? files.length > 0
      : tab === "text"
        ? text.trim().length > 0
        : voiceFile !== null);

  const submit = async () => {
    if (!canShare) return;
    setPosting(true);
    try {
      let created;
      let summary = "Status added";
      if (tab === "text") {
        created = await createStatus({ mediaType: "text", text: text.trim(), background });
      } else if (tab === "voice" && voiceFile) {
        const uploaded = await uploadStatusFile(voiceFile);
        created = await createStatus({
          ...uploaded,
          durationSec: voiceNoteSeconds(voiceFile.name) || Math.max(1, voice.seconds),
          caption,
        });
      } else {
        // Upload everything first; the status is created in one request only if all uploads worked.
        const items = await Promise.all(files.map(uploadStatusFile));
        created = await createStatus({ ...items[0], items, caption });
        summary = `Status added (${items.length} item${items.length === 1 ? "" : "s"})`;
      }
      const [group] = created;
      if (group) dispatch(upsertStatusGroup(group));
      resetComposer();
      onOpenChange(false);
      toast.success(summary);
    } catch (error) {
      toast.error((error as Error).message || "Could not post your status");
    } finally {
      setPosting(false);
    }
  };

  // While the composer is open the address bar reads /status, so Back closes it. Leaving by the X
  // button steps back through the history too, and lands in the same place as the Back button.
  const leave = () => {
    if (!posting) resetComposer();
    onOpenChange(false);
  };
  const exit = useStatusRoute(open, leave);
  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) onOpenChange(true);
    else exit();
  };

  const current = previewItems[Math.min(active, previewItems.length - 1)];
  const bg = statusBackground(background);
  const showCaption = tab === "media" ? files.length > 0 : tab === "voice" && voiceFile !== null;
  const shareLabel = tab === "media" && files.length > 1 ? `Share ${files.length}` : "Share";

  // Walking away from a recording would leave it running with nothing on screen.
  const lock = tab === "voice" && voice.recording ? "voice" : undefined;

  return (
    <ScreenDialog
      open={open}
      onOpenChange={handleOpenChange}
      title="Add status"
      dark
      className="h-[min(48rem,94vh)] max-w-md"
    >
      <MediaInputs galleryRef={galleryRef} cameraRef={cameraRef} onFiles={addFiles} />

      {/* One canvas for the whole screen: black for photos, the chosen colour for text. */}
      <div
        className={cn(
          "relative flex min-h-0 flex-1 flex-col text-white",
          tab === "voice" ? "bg-linear-to-b from-brand/35 via-zinc-950 to-zinc-950" : "bg-zinc-950"
        )}
        style={tab === "text" ? { background: bg.css } : undefined}
      >
        <header className="flex shrink-0 items-center justify-between gap-2 px-3 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))] sm:pt-3">
          <RoundButton onClick={() => handleOpenChange(false)} disabled={posting} aria-label="Close">
            <X className="size-5" />
          </RoundButton>

          {tab === "media" && current && (
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-black/40 px-3 py-1.5 text-xs font-medium backdrop-blur-sm">
                {previewItems.indexOf(current) + 1}/{previewItems.length}
              </span>
              <RoundButton
                onClick={() => removeFile(previewItems.indexOf(current))}
                disabled={posting}
                aria-label={`Remove ${current.file.name}`}
              >
                <Trash2 className="size-5" />
              </RoundButton>
            </div>
          )}
          {tab === "text" && (
            <span className="rounded-full bg-black/40 px-3 py-1.5 text-xs font-medium backdrop-blur-sm">
              {text.length}/{MAX_STATUS_TEXT}
            </span>
          )}
        </header>

        {tab === "media" && (
          <MediaStage
            current={current}
            onGallery={() => galleryRef.current?.click()}
            onCamera={() => cameraRef.current?.click()}
            max={MAX_STATUS_FILES}
            maxMegabytes={MAX_STATUS_FILE_SIZE / 1024 / 1024}
          />
        )}
        {tab === "text" && <TextStage text={text} onText={setText} background={background} />}
        {tab === "voice" && (
          <VoiceStage
            voice={voice}
            file={voiceFile}
            url={voiceUrl}
            onStart={startVoice}
            onFinish={finishVoice}
            onDiscard={discardVoice}
            disabled={posting}
          />
        )}

        <footer className="shrink-0 space-y-3 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
          {tab === "media" && files.length > 0 && (
            <MediaTray
              items={previewItems}
              active={Math.min(active, previewItems.length - 1)}
              onActive={setActive}
              onAdd={() => galleryRef.current?.click()}
              max={MAX_STATUS_FILES}
            />
          )}
          {showCaption && <CaptionBar value={caption} onChange={setCaption} disabled={posting} />}
          {tab === "text" && <BackgroundSwatches value={background} onChange={setBackground} />}

          <div className="flex items-center justify-between gap-3">
            <ModeSwitcher mode={tab} onMode={setTab} disabled={posting} lock={lock} />
            <button
              type="button"
              onClick={submit}
              disabled={!canShare}
              aria-label={shareLabel}
              className="relative flex size-14 shrink-0 items-center justify-center rounded-full bg-brand text-white shadow-lg shadow-black/30 outline-hidden transition-transform focus-visible:ring-2 focus-visible:ring-white/70 active:scale-95 disabled:opacity-40"
            >
              <Send className="size-6" />
              {tab === "media" && files.length > 1 && (
                <span
                  aria-hidden
                  className="absolute -right-1 -top-1 flex size-5 items-center justify-center rounded-full bg-white text-xs font-bold text-black"
                >
                  {files.length}
                </span>
              )}
            </button>
          </div>
        </footer>

        {posting && (
          <div
            role="status"
            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-black/65 text-sm font-medium text-white backdrop-blur-xs"
          >
            <Loader2 className="size-6 animate-spin" />
            Posting your status…
          </div>
        )}
      </div>
    </ScreenDialog>
  );
};
