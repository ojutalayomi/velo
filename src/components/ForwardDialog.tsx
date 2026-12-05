"use client";
import { CircleDashed, Loader2 } from "lucide-react";
import React, { useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { toast } from "@/lib/toast";

import { useSocket } from "@/app/providers/SocketProvider";
import { ChatPicker, PickRow } from "@/components/chat/ChatPicker";
import { statusForwardBlockReason } from "@/lib/statusForward";
import { RootState } from "@/redux/store";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";

/** Mirrors the limits the socket server enforces. */
export const MAX_FORWARD_CHATS = 5;
export const MAX_FORWARD_MESSAGES = 20;

/** Stand-in row for the user's own status; it is never sent to the socket as a chat id. */
const STATUS_TARGET = "__my_status__";

type ForwardAck = {
  ok: boolean;
  error?: string;
  results?: { chatId: string; ok: boolean; error?: string }[];
};

interface Props {
  messageIds: string[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onForwarded: () => void;
}

const ForwardForm: React.FC<Props> = ({ messageIds, onOpenChange, onForwarded }) => {
  const socket = useSocket();
  const [selected, setSelected] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const messages = useSelector((state: RootState) => state.chat.messages);

  // A message can be added to status one at a time, and only the kinds a status can show.
  const canShareToStatus = useMemo(() => {
    if (messageIds.length !== 1) return false;
    const m = messages?.find((x) => String(x._id) === messageIds[0]);
    if (!m) return false;
    return (
      statusForwardBlockReason({
        messageType: m.messageType,
        content: m.content,
        attachmentCount: m.attachments?.length ?? 0,
        viewOnce: Boolean((m as { viewOnce?: boolean }).viewOnce),
      }) === null
    );
  }, [messages, messageIds]);

  const toggle = (id: string) =>
    setSelected((current) => {
      if (current.includes(id)) return current.filter((x) => x !== id);
      if (id !== STATUS_TARGET && current.filter((x) => x !== STATUS_TARGET).length >= MAX_FORWARD_CHATS) {
        toast.error(`You can forward to up to ${MAX_FORWARD_CHATS} chats at once`);
        return current;
      }
      return [...current, id];
    });

  const send = async () => {
    if (sending || selected.length === 0) return;
    const chatIds = selected.filter((id) => id !== STATUS_TARGET);
    const toStatus = selected.includes(STATUS_TARGET);
    if (chatIds.length > 0 && !socket) return;
    setSending(true);

    const statusDone = toStatus
      ? fetch("/api/statuses/forward", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messageId: messageIds[0] }),
        })
          .then(async (res) => (res.ok ? null : ((await res.json().catch(() => ({}))).message as string) || "Couldn't add to status"))
          .catch(() => "Couldn't add to status")
      : Promise.resolve(null);

    type ChatOutcome = { sent: boolean; error?: string; failedCount?: number; firstFailure?: string };
    const chatsDone: Promise<ChatOutcome> =
      chatIds.length === 0
        ? Promise.resolve({ sent: false })
        : new Promise((resolve) => {
            socket!.timeout(30_000).emit(
              "forwardMessages",
              { messageIds, chatIds },
              (timedOut: Error | null, result?: ForwardAck) => {
                if (timedOut || !result) {
                  resolve({ sent: false, error: "Forwarding is taking too long. Check the chats before trying again." });
                  return;
                }
                const failed = result.results?.filter((r) => !r.ok) ?? [];
                if (!result.ok) {
                  resolve({ sent: false, error: result.error ?? failed[0]?.error ?? "Could not forward messages" });
                  return;
                }
                resolve({ sent: true, failedCount: failed.length, firstFailure: failed[0]?.error });
              }
            );
          });

    const [statusError, chats] = await Promise.all([statusDone, chatsDone]);
    setSending(false);
    if (chats.error) toast.error(chats.error);
    if (statusError) toast.error(statusError);

    const sentStatus = toStatus && !statusError;
    // Stay open when nothing went through, so the user can retry.
    if (!chats.sent && !sentStatus) return;
    // One message about the whole send: a warning if anything was left out, otherwise a success.
    const failedChats = chats.failedCount ?? 0;
    if (failedChats > 0) {
      toast.warning(
        `${sentStatus ? "Added to your status, but " : "Forwarded, but "}${failedChats} chat${failedChats === 1 ? "" : "s"} failed`,
        { description: chats.firstFailure }
      );
    } else {
      toast.success(
        chats.sent && sentStatus
          ? "Forwarded and added to your status"
          : sentStatus
            ? "Added to your status"
            : messageIds.length === 1
              ? "Message forwarded"
              : "Messages forwarded"
      );
    }
    onForwarded();
    onOpenChange(false);
  };

  return (
    <>
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle>Forward to</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>
          {messageIds.length} {messageIds.length === 1 ? "message" : "messages"} selected. Choose up
          to {MAX_FORWARD_CHATS} chats{canShareToStatus ? ", or add it to your status" : ""}.
        </ResponsiveDialogDescription>
      </ResponsiveDialogHeader>

      <ChatPicker
        selected={selected}
        onToggle={toggle}
        emptyText="No chats to forward to"
        leading={
          canShareToStatus && (
            <li>
              <PickRow
                checked={selected.includes(STATUS_TARGET)}
                onToggle={() => toggle(STATUS_TARGET)}
                label="My status"
                icon={
                  <span className="flex size-9 items-center justify-center rounded-full bg-brand/10 text-brand">
                    <CircleDashed className="size-5" />
                  </span>
                }
              />
            </li>
          )
        }
      />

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
          disabled={sending || selected.length === 0 || (!socket && selected.some((id) => id !== STATUS_TARGET))}
          className="flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50"
        >
          {sending && <Loader2 className="size-4 animate-spin" />}
          Forward{selected.length ? ` (${selected.length})` : ""}
        </button>
      </div>
    </>
  );
};

const ForwardDialog: React.FC<Props> = (props) => (
  <ResponsiveDialog open={props.open} onOpenChange={props.onOpenChange}>
    <ResponsiveDialogContent className="max-w-md">
      {/* Mounted only while open, so the selection always starts empty. */}
      <ForwardForm {...props} />
    </ResponsiveDialogContent>
  </ResponsiveDialog>
);

export default ForwardDialog;
