"use client";
import { Loader2 } from "lucide-react";
import { useState } from "react";

import { ChatPicker } from "@/components/chat/ChatPicker";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { MAX_REEL_CHATS } from "@/lib/reelShare";
import { sendReelToChats } from "@/lib/reelShareApi";
import { toast } from "@/lib/toast";

function ShareReelForm({ postId, onOpenChange }: { postId: string; onOpenChange: (open: boolean) => void }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [sending, setSending] = useState(false);

  const toggle = (id: string) =>
    setSelected((current) => {
      if (current.includes(id)) return current.filter((x) => x !== id);
      if (current.length >= MAX_REEL_CHATS) {
        toast.error(`You can send to up to ${MAX_REEL_CHATS} chats at once`);
        return current;
      }
      return [...current, id];
    });

  const send = async () => {
    if (sending || selected.length === 0) return;
    setSending(true);
    const result = await sendReelToChats(postId, selected);
    setSending(false);
    // Stay open when nothing went through, so the person can try again.
    if (!result.ok) return void toast.error(result.message);
    if (result.sent === 0) return void toast.error(result.failed[0]?.error ?? "Could not send the reel");
    if (result.failed.length > 0) {
      toast.warning(`Sent, but ${result.failed.length} chat${result.failed.length === 1 ? "" : "s"} failed`, {
        description: result.failed[0]?.error,
      });
    } else {
      toast.success(result.sent === 1 ? "Reel sent" : `Reel sent to ${result.sent} chats`);
    }
    onOpenChange(false);
  };

  return (
    <>
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle>Send in chat</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>
          They get a link that opens this reel. Choose up to {MAX_REEL_CHATS} chats.
        </ResponsiveDialogDescription>
      </ResponsiveDialogHeader>

      <ChatPicker selected={selected} onToggle={toggle} emptyText="No chats to send to" />

      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          disabled={sending}
          className="rounded-lg px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 disabled:opacity-50 dark:text-gray-300 dark:hover:bg-neutral-800"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={send}
          disabled={sending || selected.length === 0}
          className="flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50"
        >
          {sending && <Loader2 className="size-4 animate-spin" />}
          Send{selected.length ? ` (${selected.length})` : ""}
        </button>
      </div>
    </>
  );
}

/** Pick chats to send a reel to. A dialog on desktop, a sheet on phones. */
export default function ShareReelDialog({
  postId,
  open,
  onOpenChange,
}: {
  postId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent className="max-w-md">
        {/* Mounted only while open, so the selection always starts empty. */}
        <ShareReelForm postId={postId} onOpenChange={onOpenChange} />
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
