"use client";

import { Loader2, Lock } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useChatLockSession, useChatLockState } from "@/hooks/useChatLock";
import { verifyWithPasskey } from "@/lib/chatLockClient";
import { openChat } from "@/lib/chatLockStore";

/**
 * Covers a chat that has the lock on until a passkey opens it. Put it first inside the chat page's root element.
 */
export function ChatLockGate({ chatId, name }: { chatId: string | undefined; name?: string }) {
  const { enabled, locked } = useChatLockState(chatId);
  useChatLockSession(chatId, enabled && !locked);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!chatId || !enabled || !locked) return null;

  const unlock = async () => {
    setBusy(true);
    setError("");
    const result = await verifyWithPasskey();
    setBusy(false);
    if (result.ok) openChat(chatId);
    else if (!result.cancelled) setError(result.message);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Chat locked"
      // Same box as the chat settings panel (see SettingsShell): absolute, from where the chat starts,
      // the chat's width on desktop and the full screen on phones. Don't make the chat root `relative`:
      // that would shrink the settings panel to half of the chat.
      className="absolute z-50 flex size-full max-h-screen min-h-screen flex-col items-center justify-center gap-4 bg-gray-50 p-8 text-center tablets1:w-1/2 dark:bg-zinc-950 dark:text-slate-200"
    >
      <div className="flex size-16 items-center justify-center rounded-full bg-brand/10 text-brand">
        <Lock className="size-7" />
      </div>
      <div>
        <h2 className="text-lg font-bold">{name ? `${name} is locked` : "This chat is locked"}</h2>
        <p className="mt-1 max-w-xs text-sm text-gray-500 dark:text-gray-400">
          Use your passkey to open it. It locks again after 5 minutes without use, or when you leave.
        </p>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-500">
          {error}
        </p>
      )}
      <Button onClick={unlock} disabled={busy} className="w-full max-w-xs">
        {busy ? (
          <>
            <Loader2 className="mr-2 size-4 animate-spin" />
            Waiting for passkey
          </>
        ) : (
          "Unlock with passkey"
        )}
      </Button>
    </div>
  );
}
