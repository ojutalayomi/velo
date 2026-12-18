"use client";
import React from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { plainPreview } from "@/lib/chatPreview";
import type { MessageHit } from "@/lib/chatSearch";
import { formatChatTime } from "@/lib/chatTime";
import { snippetAround, splitHighlight } from "@/lib/searchText";

/** The text of a hit with the part that matched marked. */
export function HitSnippet({ hit, query }: { hit: MessageHit; query: string }) {
  const text = hit.messageType === "Markdown" ? plainPreview(hit.content) : hit.content;
  return (
    <>
      {splitHighlight(snippetAround(text, query), query).map((part, index) =>
        part.match ? (
          <mark key={index} className="rounded bg-brand/25 px-0.5 text-inherit">
            {part.text}
          </mark>
        ) : (
          <React.Fragment key={index}>{part.text}</React.Fragment>
        )
      )}
    </>
  );
}

type Props = {
  hit: MessageHit;
  query: string;
  /** The person looking, so their own messages read "You". */
  userId: string;
  /** Shown as the title with an avatar (a search across chats). Leave out inside one chat. */
  chat?: { name: string; displayPicture?: string };
  /** Put the sender's name before the text (groups, and always for your own messages). */
  showSender: boolean;
  onClick: () => void;
};

/** One search hit: who, when, and the words around the match. Used by the chat list search and the in-chat search. */
export default function MessageHitRow({ hit, query, userId, chat, showSender, onClick }: Props) {
  const mine = hit.sender.id === userId;
  const who = mine ? "You" : (hit.sender.name || hit.sender.username || "").split(" ")[0];
  const title = chat ? chat.name : mine ? "You" : hit.sender.name || hit.sender.username || "";
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-gray-50 dark:hover:bg-zinc-900"
    >
      {chat && (
        <Avatar className="mt-0.5 size-11 shrink-0">
          <AvatarImage src={chat.displayPicture} />
          <AvatarFallback className="capitalize">{chat.name?.slice(0, 2)}</AvatarFallback>
        </Avatar>
      )}
      <span className="min-w-0 grow">
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate font-medium">{title}</span>
          <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">{formatChatTime(hit.timestamp)}</span>
        </span>
        <span className="line-clamp-2 text-sm text-gray-600 dark:text-gray-400">
          {chat && showSender && who ? <span className="font-medium">{who}: </span> : null}
          <HitSnippet hit={hit} query={query} />
        </span>
      </span>
    </button>
  );
}
