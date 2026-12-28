"use client";

import { Phone, Video } from "lucide-react";
import { useState } from "react";

import { Switch } from "@/components/ui";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { MAX_CALL_PEOPLE, type CallType } from "@/lib/call/callState";

import { useOptionalCall } from "./callContext";
import PeoplePicker from "./PeoplePicker";

const KINDS: { type: CallType; label: string; Icon: typeof Phone }[] = [
  { type: "audio", label: "Voice call", Icon: Phone },
  { type: "video", label: "Video call", Icon: Video },
];

/** Start a call with people you pick; they don't need to share a group. */
export default function NewCallDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const call = useOptionalCall();
  const [withLink, setWithLink] = useState(false);
  const busy = !call || call.state.status !== "idle";
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange} mobile="fullscreen">
      <ResponsiveDialogContent className="flex max-h-[80vh] max-w-md flex-col">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>New call</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Pick who to call, or share a link. You don&apos;t need a group.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <PeoplePicker
          max={MAX_CALL_PEOPLE - 1}
          actions={(picked) => (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-4 rounded-xl bg-current/5 px-4 py-3">
                <label htmlFor="call-link" className="flex-1 cursor-pointer text-sm">
                  <span className="block font-medium">Create a link to share</span>
                  <span className="block opacity-70">You let in each person who opens it.</span>
                </label>
                <Switch id="call-link" checked={withLink} onChange={setWithLink} />
              </div>
              <div className="flex gap-2">
                {KINDS.map(({ type, label, Icon }) => (
                  <button
                    key={type}
                    type="button"
                    disabled={busy || (picked.length === 0 && !withLink)}
                    onClick={() =>
                      // Stays open if the call can't start (offline), so the choice isn't lost.
                      void call?.startPeopleCall({
                        callType: type,
                        people: picked,
                        withLink,
                        onStart: () => onOpenChange(false),
                      })
                    }
                    className="flex flex-1 items-center justify-center gap-2 rounded-full bg-brand py-3 text-sm font-medium text-white hover:bg-tomatom disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Icon size={18} />
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
        />
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
