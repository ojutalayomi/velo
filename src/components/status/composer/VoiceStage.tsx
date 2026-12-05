"use client";

import { Mic } from "lucide-react";

import { VoiceRecorderBar } from "@/components/chat/VoiceRecorderBar";
import { Button } from "@/components/ui/button";
import { VoiceNotePlayer } from "@/components/VoiceNotePlayer";
import { MAX_VOICE_SECONDS, type useVoiceRecorder } from "@/hooks/useVoiceRecorder";
import { formatClock } from "@/lib/voiceNote";

/** A voice status: record, listen back, and record again if it was not right. */
export function VoiceStage({
  voice,
  file,
  url,
  onStart,
  onFinish,
  onDiscard,
  disabled,
}: {
  voice: ReturnType<typeof useVoiceRecorder>;
  file: File | null;
  url: string | null;
  onStart: () => void;
  onFinish: () => void;
  onDiscard: () => void;
  disabled: boolean;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 px-6 py-8">
      {file && url ? (
        <>
          <VoiceNotePlayer url={url} name={file.name} className="w-full max-w-sm" />
          <Button
            variant="outline"
            className="rounded-full border-white/30 bg-transparent text-white hover:bg-white/10 hover:text-white"
            onClick={onDiscard}
            disabled={disabled}
          >
            Record again
          </Button>
        </>
      ) : voice.recording || voice.processing ? (
        <div className="w-full max-w-sm rounded-2xl bg-black/40 backdrop-blur-sm">
          <VoiceRecorderBar voice={voice} onSend={onFinish} />
        </div>
      ) : (
        <>
          <button
            type="button"
            onClick={onStart}
            aria-label="Record a voice status"
            className="flex size-24 items-center justify-center rounded-full bg-brand text-white shadow-xl shadow-brand/30 outline-hidden transition-transform focus-visible:ring-2 focus-visible:ring-white/70 active:scale-95"
          >
            <Mic className="size-10" />
          </button>
          <div className="space-y-1 text-center">
            <p className="font-semibold text-white">Tap to record</p>
            <p className="text-sm text-white/60">Up to {formatClock(MAX_VOICE_SECONDS)}</p>
          </div>
        </>
      )}
    </div>
  );
}
VoiceStage.displayName = "VoiceStage";
