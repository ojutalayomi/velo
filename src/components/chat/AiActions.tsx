"use client";

import { Check, Loader2, PenLine, UserMinus, UserPlus, Volume2, VolumeX } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, useState } from "react";

import { useUser } from "@/app/providers/UserProvider";
import { Button } from "@/components/ui/button";
import { aiActionLabel, type AiAction, type AiPersonAction } from "@/lib/aiActions";
import { prefillComposer } from "@/lib/composePrefill";
import { submitFollowUpdate } from "@/lib/followApi";
import { toast } from "@/lib/toast";
import { setUserMuted } from "@/lib/userRelations";

/** True inside the chat with the assistant, the only place its offers are shown as buttons. */
export const AssistantChatContext = createContext(false);

const ICONS = { follow: UserPlus, unfollow: UserMinus, mute: VolumeX, unmute: Volume2, post: PenLine };
const DONE: Record<AiPersonAction, string> = {
  follow: "Following",
  unfollow: "Unfollowed",
  mute: "Muted",
  unmute: "Unmuted",
};

async function changeFollow(myId: string, userId: string, follow: boolean): Promise<{ error?: string; done?: string }> {
  try {
    const res = await submitFollowUpdate({ followerId: myId, followedId: userId, follow });
    const body = (await res.json().catch(() => null)) as { message?: string; requested?: boolean } | null;
    if (!res.ok) return { error: body?.message || "Something went wrong. Try again." };
    return body?.requested ? { done: "Requested" } : {};
  } catch {
    return { error: "You're offline. Try again when you're back online." };
  }
}

function AiActionButton({ action }: { action: AiAction }) {
  const router = useRouter();
  const { userdata } = useUser();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const Icon = busy ? Loader2 : done ? Check : ICONS[action.kind];

  const run = async () => {
    if (action.kind === "post") {
      prefillComposer(action.text);
      router.push("/compose/post");
      return;
    }
    setBusy(true);
    const { kind, userId } = action;
    const result: { error?: string; done?: string } =
      kind === "follow" || kind === "unfollow"
        ? await changeFollow(String(userdata._id), userId, kind === "follow")
        : { error: (await setUserMuted(userId, kind === "mute")) ?? undefined };
    setBusy(false);
    if (result.error) toast.error(result.error);
    else setDone(result.done ?? DONE[kind]);
  };

  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="h-auto min-h-9 max-w-full rounded-full"
      disabled={busy || !!done}
      onClick={(event) => {
        event.stopPropagation();
        void run();
      }}
    >
      <Icon className={`size-4 shrink-0 ${busy ? "animate-spin" : ""}`} aria-hidden />
      <span className="truncate">{done && action.kind !== "post" ? `${done} @${action.username}` : aiActionLabel(action)}</span>
    </Button>
  );
}

export function AiActions({ actions }: { actions: AiAction[] }) {
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {actions.map((action, i) => (
        <AiActionButton key={`${action.kind}-${i}`} action={action} />
      ))}
    </div>
  );
}
