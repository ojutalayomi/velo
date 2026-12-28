"use client";

import { Check, Search } from "lucide-react";
import { useState } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useCallContacts } from "@/hooks/useCallContacts";
import type { CallPerson } from "@/lib/call/callState";
import { cn } from "@/lib/utils";

/**
 * Pick who to call, from the people you already chat with. Colours follow the surrounding text, so
 * it works on the app's pages and on the (always dark) call screen.
 */
export default function PeoplePicker({
  max,
  exclude = [],
  actions,
}: {
  /** How many more people fit in the call. */
  max: number;
  /** People already in the call. */
  exclude?: string[];
  /** The buttons under the list. */
  actions: (picked: CallPerson[]) => React.ReactNode;
}) {
  const contacts = useCallContacts().filter((person) => !exclude.includes(person.id));
  const [query, setQuery] = useState("");
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const picked = contacts.filter((person) => pickedIds.includes(person.id));
  const full = picked.length >= max;
  const shown = contacts.filter((person) =>
    person.name.toLowerCase().includes(query.trim().toLowerCase())
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <label className="flex items-center gap-2 rounded-full bg-current/10 px-4 py-2.5">
        <Search size={18} className="shrink-0 opacity-60" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search people"
          aria-label="Search people"
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-current placeholder:opacity-60 sm:text-sm"
        />
      </label>
      <p className="px-1 text-xs opacity-70" aria-live="polite">
        {max <= 0
          ? "This call is full"
          : full
            ? `${picked.length} picked, that's the most that fit`
            : `${picked.length} picked, up to ${max}`}
      </p>
      <div role="group" aria-label="People" className="min-h-40 flex-1 overflow-y-auto">
        {shown.map((person) => {
          const selected = pickedIds.includes(person.id);
          return (
            <button
              key={person.id}
              type="button"
              role="checkbox"
              aria-checked={selected}
              disabled={!selected && full}
              onClick={() =>
                setPickedIds((ids) =>
                  selected ? ids.filter((id) => id !== person.id) : [...ids, person.id]
                )
              }
              className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-current/5 disabled:opacity-40"
            >
              <Avatar className="size-11">
                <AvatarImage src={person.avatar} alt="" className="object-cover" />
                <AvatarFallback className="bg-zinc-500 text-sm text-white">
                  {person.name.slice(0, 2).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <span className="min-w-0 flex-1 truncate font-medium">{person.name}</span>
              <span
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full border-2",
                  selected ? "border-brand bg-brand text-white" : "border-current/30"
                )}
              >
                {selected && <Check size={14} />}
              </span>
            </button>
          );
        })}
        {shown.length === 0 && (
          <p className="px-4 py-10 text-center text-sm opacity-70">
            {query.trim()
              ? "Nobody by that name in your chats."
              : "You can call people you've messaged. Start a chat with someone first."}
          </p>
        )}
      </div>
      {actions(picked)}
    </div>
  );
}
