"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

import { useCall } from "./callContext";

/** Someone from the call's link wants to come in. Over the call, or the page when it is minimized. */
export default function AskingBanner() {
  const { state, answerAsking } = useCall();
  const [first, ...more] = state.asking;
  if (!first) return null;
  return (
    <div
      role="group"
      aria-label={`${first.name} wants to join`}
      className={cn(
        "fixed inset-x-3 z-100 mx-auto flex max-w-sm flex-col gap-3 rounded-2xl bg-zinc-800 p-3 text-white shadow-2xl ring-1 ring-white/15",
        state.minimized
          ? "top-[max(1rem,env(safe-area-inset-top))]"
          : "top-[calc(max(1rem,env(safe-area-inset-top))+3.75rem)]"
      )}
    >
      <div className="flex items-center gap-3">
        <Avatar className="size-10">
          <AvatarImage src={first.avatar} alt="" className="object-cover" />
          <AvatarFallback className="bg-zinc-600 text-sm">{first.name.slice(0, 2).toUpperCase()}</AvatarFallback>
        </Avatar>
        <p role="status" className="min-w-0 flex-1 text-sm">
          <span className="block truncate font-medium">{first.name}</span>
          <span className="block text-white/70">
            wants to join{more.length > 0 && ` · ${more.length} more waiting`}
          </span>
        </p>
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => answerAsking(first.id, false)}
          className="flex-1 rounded-full bg-white/10 py-2.5 text-sm font-medium hover:bg-white/20"
        >
          Don&apos;t let in
        </button>
        <button
          type="button"
          onClick={() => answerAsking(first.id, true)}
          className="flex-1 rounded-full bg-brand py-2.5 text-sm font-medium hover:bg-tomatom"
        >
          Let in
        </button>
      </div>
    </div>
  );
}
