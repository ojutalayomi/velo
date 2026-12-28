"use client";

import { Copy, Link2, Share2 } from "lucide-react";

import { callLinkPath } from "@/lib/call/callState";
import { toast } from "@/lib/toast";

import { useCall } from "./callContext";

const button =
  "flex flex-1 items-center justify-center gap-2 rounded-full bg-white/10 px-4 py-2.5 text-sm font-medium hover:bg-white/20";

/** Makes the current call's link, then copies or shares it. For the (always dark) call screen. */
export default function CallLinkShare() {
  const { state, createLink } = useCall();
  if (!state.link) {
    return (
      <button type="button" onClick={createLink} className={`${button} w-full flex-none`}>
        <Link2 size={18} aria-hidden />
        Create a link to this call
      </button>
    );
  }
  const url = `${window.location.origin}${callLinkPath(state.link)}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Call link copied");
    } catch {
      toast.error("Could not copy the link. Select it and copy it yourself.");
    }
  };
  return (
    <div className="flex w-full flex-col gap-2">
      <input
        readOnly
        value={url}
        aria-label="Call link"
        onFocus={(e) => e.currentTarget.select()}
        className="w-full truncate rounded-full bg-white/10 px-4 py-2.5 text-base outline-none sm:text-sm"
      />
      <div className="flex gap-2">
        <button type="button" onClick={() => void copy()} className={button}>
          <Copy size={18} aria-hidden />
          Copy link
        </button>
        {"share" in navigator && (
          <button
            type="button"
            // Closing the share sheet rejects; there is nothing to do about it.
            onClick={() => void navigator.share({ title: "Join my OyaGist call", url }).catch(() => {})}
            className={button}
          >
            <Share2 size={18} aria-hidden />
            Share
          </button>
        )}
      </div>
      <p className="text-center text-xs text-white/60">
        People need an OyaGist account, and are let in one by one. The link stops working when the call ends.
      </p>
    </div>
  );
}
