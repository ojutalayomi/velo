"use client";
import { Check } from "lucide-react";
import { ReactNode, useMemo, useState } from "react";
import { useSelector } from "react-redux";

import { useUser } from "@/app/providers/UserProvider";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { RootState } from "@/redux/store";

/** One tappable row with a round check on the right. */
export function PickRow({
  checked,
  onToggle,
  icon,
  label,
}: {
  checked: boolean;
  onToggle: () => void;
  icon: ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={checked}
      className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-gray-100 dark:hover:bg-neutral-800"
    >
      {icon}
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{label}</span>
      <span
        className={cn(
          "flex size-5 items-center justify-center rounded-full border",
          checked ? "border-brand bg-brand text-white" : "border-gray-300"
        )}
      >
        {checked && <Check className="size-3.5" />}
      </span>
    </button>
  );
}

/**
 * The chats you can send something to, newest first, with a search box: the part of "Forward to" and
 * "Send reel" that is the same. Announcement-only groups are left out unless you are an admin there.
 * It only reports what was tapped; the caller decides how many can be chosen and what sending means.
 * `leading` adds rows above the chats (the forward dialog's "My status").
 */
export function ChatPicker({
  selected,
  onToggle,
  leading,
  emptyText = "No chats to send to",
}: {
  selected: string[];
  onToggle: (chatId: string) => void;
  leading?: ReactNode;
  emptyText?: string;
}) {
  const { userdata } = useUser();
  const conversations = useSelector((state: RootState) => state.chat.conversations);
  const [query, setQuery] = useState("");

  const chats = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return conversations
      .filter((c) => !c.deleted)
      .filter((c) => !c.onlyAdminsCanSend || c.adminIds?.includes(userdata._id))
      .filter((c) => !needle || c.name.toLowerCase().includes(needle))
      .sort((a, b) => new Date(b.lastUpdated).getTime() - new Date(a.lastUpdated).getTime());
  }, [conversations, query, userdata._id]);

  return (
    <>
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search chats"
        aria-label="Search chats"
        autoComplete="off"
        className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-hidden focus:border-brand focus:ring-1 focus:ring-brand dark:border-neutral-600 dark:bg-neutral-800"
      />

      <ul className="max-h-72 space-y-1 overflow-y-auto">
        {leading}
        {chats.map((chat) => (
          <li key={chat.id}>
            <PickRow
              checked={selected.includes(chat.id)}
              onToggle={() => onToggle(chat.id)}
              label={chat.name}
              icon={
                <Avatar className="size-9">
                  <AvatarFallback>{chat.name.slice(0, 2).toUpperCase()}</AvatarFallback>
                  <AvatarImage src={chat.displayPicture} className="object-cover" alt="" />
                </Avatar>
              }
            />
          </li>
        ))}
        {chats.length === 0 && <li className="p-4 text-center text-sm text-gray-500">{emptyText}</li>}
      </ul>
    </>
  );
}
