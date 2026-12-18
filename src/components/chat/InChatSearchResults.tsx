"use client";
import { MessageSquare } from "lucide-react";
import React, { useMemo } from "react";

import MessageHitRow from "@/components/chat/MessageHitRow";
import { useServerMessageSearch } from "@/hooks/useServerMessageSearch";
import type { MessageHit } from "@/lib/chatSearch";
import { mergeHits, searchLoadedMessages } from "@/lib/localMessageSearch";
import { normalizeSearchQuery } from "@/lib/searchText";
import type { MessageAttributes } from "@/lib/types/type";

type Props = {
  chatId: string;
  query: string;
  /** This chat's messages that are already in the browser. */
  messages: MessageAttributes[];
  userId: string;
  onPick: (hit: MessageHit) => void;
};

/**
 * Results of searching inside one chat. The loaded messages answer at once (and offline); the
 * server adds older ones that were never loaded. Picking one opens the chat at that message, which
 * loads the messages around it if they are not here yet.
 */
export default function InChatSearchResults({ chatId, query, messages, userId, onPick }: Props) {
  const q = normalizeSearchQuery(query);
  const server = useServerMessageSearch(query, { chatId });
  const local = useMemo(() => (q ? searchLoadedMessages(messages, q) : []), [messages, q]);
  const hits = useMemo(() => mergeHits(local, server.hits), [local, server.hits]);
  const typed = query.trim().length > 0;

  if (!typed) return null;
  return (
    <div>
      {hits.length > 0 && (
        <ul>
          {hits.map((hit) => (
            <li key={hit._id}>
              <MessageHitRow hit={hit} query={q ?? query.trim()} userId={userId} showSender={false} onClick={() => onPick(hit)} />
            </li>
          ))}
        </ul>
      )}
      {server.searching && (
        <p role="status" className="px-4 py-2 text-sm text-gray-500 dark:text-gray-400">
          {hits.length > 0 ? "Searching older messages…" : "Searching messages…"}
        </p>
      )}
      {!server.searching && server.error && (
        <div role="alert" className="px-4 py-2 text-sm text-gray-600 dark:text-gray-400">
          {hits.length > 0 ? "Couldn't search older messages." : "Couldn't search messages."}{" "}
          <button type="button" onClick={server.retry} className="text-brand underline">
            Try again
          </button>
        </div>
      )}
      {!server.searching && server.hasMore && (
        <button
          type="button"
          onClick={() => void server.loadMore()}
          disabled={server.loadingMore}
          className="mx-4 my-2 rounded-full px-4 py-1.5 text-sm shadow-bar disabled:opacity-60 dark:shadow-bar-dark"
        >
          {server.loadingMore ? "Loading…" : "Show more"}
        </button>
      )}
      {hits.length === 0 && !server.searching && !server.error && (
        <div className="flex flex-col items-center justify-center py-2 text-center">
          <MessageSquare className="mx-auto h-12 w-12 text-gray-400" />
          <h3 className="mt-2 text-sm font-medium text-gray-900 dark:text-slate-200">
            {q ? "No messages found" : "Type at least 2 characters"}
          </h3>
        </div>
      )}
    </div>
  );
}
