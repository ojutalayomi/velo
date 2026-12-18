"use client";
import { ArrowLeft, Clock, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import React, { useCallback, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";

import MessageHitRow from "@/components/chat/MessageHitRow";
import { useServerMessageSearch } from "@/hooks/useServerMessageSearch";
import {
  matchChats,
  SEARCH_FILTERS,
  type SearchFilter,
  showsChats,
  showsMessages,
} from "@/lib/chatListSearch";
import { isChatLockEnabled } from "@/lib/chatLockStore";
import {
  readRecentSearches,
  withRecentSearch,
  writeRecentSearches,
} from "@/lib/chatRecentSearches";
import type { MessageHit } from "@/lib/chatSearch";
import { mergeHits, searchLoadedMessages } from "@/lib/localMessageSearch";
import { MIN_SEARCH_LENGTH, normalizeSearchQuery } from "@/lib/searchText";
import type { ConvoType } from "@/lib/types/type";
import { cn } from "@/lib/utils";
import type { RootState } from "@/redux/store";

import ChatListPage, { chatHref } from "./ChatListPage";

type Props = {
  conversations: ConvoType[];
  userId: string;
  /** The text to start with: the address keeps it, so back and refresh bring the search back. */
  initialQuery?: string;
  onQueryChange?: (query: string) => void;
  onClose: () => void;
};

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="px-4 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
      {children}
    </h2>
  );
}

/**
 * Full-screen search for the chat list. Chats and groups are matched by name in the browser as you
 * type. Messages are matched in two steps: the ones already on this device answer at once (and
 * offline), then the server adds older ones the browser hasn't loaded. Tapping a message opens its
 * chat at that message. Messages of locked chats are never shown.
 */
export default function ChatSearchScreen({ conversations, userId, initialQuery = "", onQueryChange, onClose }: Props) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQueryState] = useState(initialQuery);
  const [filter, setFilter] = useState<SearchFilter>("all");
  const [recents, setRecents] = useState<string[]>(() => readRecentSearches(userId));
  const loaded = useSelector((state: RootState) => state.chat.messages);

  const setQuery = (next: string) => {
    setQueryState(next);
    onQueryChange?.(next);
  };

  const server = useServerMessageSearch(query, { enabled: showsMessages(filter) });
  const q = normalizeSearchQuery(query);

  const chatMatches = useMemo(() => matchChats(conversations, query, filter), [conversations, query, filter]);
  const byId = useMemo(() => new Map(conversations.map((chat) => [chat.id, chat])), [conversations]);

  // Never show text from a chat that is locked on this device, or from one the person deleted.
  const allowed = useCallback(
    (chatId: string) => {
      const chat = byId.get(chatId);
      return !!chat && !chat.deleted && !isChatLockEnabled(chatId);
    },
    [byId]
  );
  const localHits = useMemo(
    () => (showsMessages(filter) && q ? searchLoadedMessages(loaded, q, allowed) : []),
    [loaded, q, filter, allowed]
  );
  const hits = useMemo(
    () => mergeHits(localHits, server.hits.filter((hit) => allowed(hit.chatId))),
    [localHits, server.hits, allowed]
  );

  const remember = useCallback(
    (text: string) => {
      const next = withRecentSearch(readRecentSearches(userId), text);
      writeRecentSearches(userId, next);
      setRecents(next);
    },
    [userId]
  );

  const openHit = (hit: MessageHit) => {
    const chat = byId.get(hit.chatId);
    if (!chat) return;
    remember(q ?? query);
    // The search stays in the history (its address keeps the text), so Back returns to it.
    router.push(`${chatHref(chat)}?message=${encodeURIComponent(hit._id)}`);
  };

  const trimmed = query.trim();
  const tooShort = trimmed.length > 0 && trimmed.length < MIN_SEARCH_LENGTH;
  const hasQuery = trimmed.length > 0;
  const nothingFound =
    hasQuery &&
    !tooShort &&
    !server.searching &&
    chatMatches.length === 0 &&
    hits.length === 0 &&
    !(showsMessages(filter) && server.error);

  return (
    <div
      role="dialog"
      aria-label="Search chats and messages"
      className="absolute inset-0 z-60 flex flex-col bg-white dark:bg-black dark:text-slate-200"
      onKeyDown={(event) => event.key === "Escape" && onClose()}
    >
      <div className="flex items-center gap-2 px-3 py-2">
        <button
          type="button"
          aria-label="Close search"
          onClick={onClose}
          className="rounded-full p-2 text-gray-600 transition-colors hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-zinc-800"
        >
          <ArrowLeft className="size-5" />
        </button>
        <div className="flex min-w-0 grow items-center gap-2 rounded-full px-3 py-1 shadow-bar dark:shadow-bar-dark">
          <Search className="size-4 shrink-0 text-gray-500" />
          <input
            ref={inputRef}
            autoFocus
            type="text"
            role="searchbox"
            aria-label="Search chats and messages"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && trimmed.length >= MIN_SEARCH_LENGTH) remember(trimmed);
            }}
            placeholder="Search chats and messages"
            maxLength={100}
            className="w-full min-w-0 bg-transparent outline-0"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              className="shrink-0 text-gray-500 hover:text-gray-800 dark:hover:text-gray-200"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      </div>

      <div role="group" aria-label="Filter results" className="flex gap-2 min-h-12 overflow-x-auto px-3 py-2">
        {SEARCH_FILTERS.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={filter === option.value}
            onClick={() => setFilter(option.value)}
            className={cn(
              "shrink-0 rounded-full px-4 py-1 text-sm shadow-bar dark:shadow-bar-dark",
              filter === option.value && "bg-brand text-white"
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="min-h-0 grow overflow-y-auto border-t dark:border-zinc-800">
        {!hasQuery ? (
          recents.length > 0 ? (
            <div>
              <div className="flex items-center justify-between pr-4">
                <SectionTitle>Recent searches</SectionTitle>
                <button
                  type="button"
                  onClick={() => {
                    writeRecentSearches(userId, []);
                    setRecents([]);
                  }}
                  className="text-xs text-gray-500 hover:text-gray-800 dark:hover:text-gray-200"
                >
                  Clear all
                </button>
              </div>
              <ul>
                {recents.map((item) => (
                  <li key={item} className="flex items-center gap-3 px-4 hover:bg-gray-50 dark:hover:bg-zinc-900">
                    <Clock className="size-4 shrink-0 text-gray-400" />
                    <button type="button" onClick={() => setQuery(item)} className="min-w-0 grow truncate py-3 text-left">
                      {item}
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${item} from recent searches`}
                      onClick={() => {
                        const next = recents.filter((other) => other !== item);
                        writeRecentSearches(userId, next);
                        setRecents(next);
                      }}
                      className="shrink-0 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                    >
                      <X className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="px-6 py-10 text-center text-sm text-gray-500 dark:text-gray-400">
              Search for people, groups and things that were said in your chats.
            </p>
          )
        ) : tooShort ? (
          <p className="px-6 py-10 text-center text-sm text-gray-500 dark:text-gray-400">
            Type at least {MIN_SEARCH_LENGTH} characters.
          </p>
        ) : (
          <>
            {showsChats(filter) && chatMatches.length > 0 && (
              <section
                aria-label="Chats"
                onClick={(event) => {
                  if ((event.target as HTMLElement).closest("a")) remember(trimmed);
                }}
              >
                <SectionTitle>{filter === "groups" ? "Groups" : "Chats"}</SectionTitle>
                <ChatListPage filteredChats={() => chatMatches} />
              </section>
            )}

            {showsMessages(filter) && (
              <section aria-label="Messages">
                {(hits.length > 0 || server.searching || server.error) && <SectionTitle>Messages</SectionTitle>}
                {hits.length > 0 && (
                  <ul>
                    {hits.map((hit) => {
                      const chat = byId.get(hit.chatId)!;
                      return (
                        <li key={hit._id}>
                          <MessageHitRow
                            hit={hit}
                            query={q ?? trimmed}
                            userId={userId}
                            chat={{ name: chat.name, displayPicture: chat.displayPicture }}
                            showSender={chat.type === "Group" || hit.sender.id === userId}
                            onClick={() => openHit(hit)}
                          />
                        </li>
                      );
                    })}
                  </ul>
                )}
                {server.searching && (
                  <p role="status" className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400">
                    {hits.length > 0 ? "Searching older messages…" : "Searching messages…"}
                  </p>
                )}
                {!server.searching && server.error && (
                  <div role="alert" className="px-4 py-3 text-sm text-gray-600 dark:text-gray-400">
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
              </section>
            )}

            {nothingFound && (
              <p className="px-6 py-10 text-center text-sm text-gray-500 dark:text-gray-400">
                No results for “{trimmed}”.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
