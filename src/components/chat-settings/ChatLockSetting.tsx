"use client";

import { Lock } from "lucide-react";
import { useState } from "react";

import { SettingsRow, SettingsSection } from "@/components/chat-settings/primitives";
import { Switch } from "@/components/ui";
import { useChatLockState, usePasskeyAvailable } from "@/hooks/useChatLock";
import { verifyWithPasskey } from "@/lib/chatLockClient";
import { openChat, setChatLockEnabled } from "@/lib/chatLockStore";
import { toast } from "@/lib/toast";

/**
 * "Lock this chat" for the settings pages. Needs a passkey on the account; the lock lives on
 * this device only. Turning it off asks for the passkey too, so a borrowed phone can't drop it.
 */
export function ChatLockSetting({ chatId }: { chatId: string | undefined }) {
  const { enabled } = useChatLockState(chatId);
  const hasPasskey = usePasskeyAvailable();
  const [busy, setBusy] = useState(false);

  if (!chatId) return null;

  const change = async (next: boolean) => {
    if (next) {
      setChatLockEnabled(chatId, true);
      openChat(chatId); // stay in the chat you just locked; it shuts when you leave
      toast.success("Chat locked on this device");
      return;
    }
    setBusy(true);
    const result = await verifyWithPasskey();
    setBusy(false);
    if (result.ok) {
      setChatLockEnabled(chatId, false);
      toast.success("Chat unlocked");
    } else if (!result.cancelled) {
      toast.error(result.message);
    }
  };

  const description =
    hasPasskey === false && !enabled
      ? "Add a passkey in your account settings to lock chats"
      : enabled
        ? "Needs your passkey to open. Only on this device."
        : "Ask for your passkey to open this chat on this device";

  return (
    <SettingsSection title="Privacy">
      <SettingsRow icon={Lock} tone="brand" title="Lock chat" description={description}>
        <Switch
          id="chat-lock"
          checked={enabled}
          disabled={busy || (!enabled && hasPasskey !== true)}
          onChange={(value: boolean) => void change(value)}
        />
      </SettingsRow>
    </SettingsSection>
  );
}
