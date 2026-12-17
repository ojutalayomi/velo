"use client";
import { ArrowLeft, Clock, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDebounceValue } from "usehooks-ts";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  matchChats,
  SEARCH_FILTERS,
  type SearchFilter,
  showsChats,
  showsMessages,
} from "@/lib/chatListSearch";
import { plainPreview } from "@/lib/chatPreview";
import { isChatLockEnabled } from "@/lib/chatLockStore";
import {
  readRecentSearches,
  withRecentSearch,
  writeRecentSearches,
} from "@/lib/chatRecentSearches";
import type { MessageHit } from "@/lib/chatSearch";
import { formatChatTime } from "@/lib/chatTime";
import { MIN_SEARCH_LENGTH, normalizeSearchQuery, snippetAround, splitHighlight } from "@/lib/searchText";
import type { ConvoType } from "@/lib/types/type";
import { cn } from "@/lib/utils";

import ChatListPage, { chatHref } from "./ChatListPage";

type Props = {
  conversations: ConvoType[];
  userId: string;
  onClose: () => void;
};

type MessageResults = {
  q: string;
  items: MessageHit[];
  hasMore: boolean;
  nextSkip: number;
  error: boolean;
};

/** Marks the matching part of a snippet. */
function Highlighted({ text, query }: { text: string; query: string }) {
  return (
    <>
      {splitHighlight(text, query).map((part, index) =>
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

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="px-4 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
      {children}
    </h2>
  );
}

/**
 * Full-screen search for the chat list: the chats and groups whose name matches (searched in the
 * browser, as you type) and the messages that match (searched on the server, after a short pause).
 * Tapping a message opens its chat at that message. Messages of locked chats are never shown.
 */
export default function ChatSearchScreen({ conversations, userId, onClose }: Props) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<SearchFilter>("all");
  const [recents, setRecents] = useState<string[]>(() => readRecentSearches(userId));
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<MessageResults | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const [debounced] = useDebounceValue(query, 300);
  const q = normalizeSearchQuery(debounced);
  const wantsMessages = showsMessages(filter) && q !== null;
  // Still waiting: the person typed since the last request went out, or it hasn't come back.
  const typingAhead = normalizeSearchQuery(query) !== q;
  const settled = wantsMessages && result?.q === q;
  const searching = showsMessages(filter) && normalizeSearchQuery(query) !== null && (typingAhead || !settled);

  useEffect(() => {
    if (!wantsMessages || !q) return;
    const controller = new AbortController();
    fetch(`/api/chats/search?q=${encodeURIComponent(q)}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data: { results: MessageHit[]; hasMore: boolean; nextSkip: number }) =>
        setResult({ q, items: data.results, hasMore: data.hasMore, nextSkip: data.nextSkip, error: false })
      )
      .catch(() => {
        if (controller.signal.aborted) return;
        setResult({ q, items: [], hasMore: false, nextSkip: 0, error: true });
      });
    return () => controller.abort();
  }, [q, wantsMessages, retry]);

  const loadMore = useCallback(async () => {
    if (!result || !result.hasMore || loadingMore || result.q !== q) return;
    setLoadingMore(true);
    try {
      const res = await fetch(
        `/api/chats/search?q=${encodeURIComponent(result.q)}&skip=${result.nextSkip}`
      );
      if (!res.ok) return;
      const data = (await res.json()) as { results: MessageHit[]; hasMore: boolean; nextSkip: number };
      setResult((current) =>
        current && current.q === result.q
          ? {
              ...current,
              items: [...current.items, ...data.results.filter((hit) => !current.items.some((x) => x._id === hit._id))],
              hasMore: data.hasMore,
              nextSkip: data.nextSkip,
            }
          : current
      );
    } catch {
      // The button stays; trying again is one tap.
    } finally {
      setLoadingMore(false);
    }
  }, [result, loadingMore, q]);

  const chatMatches = useMemo(() => matchChats(conversations, query, filter), [conversations, query, filter]);

  const byId = useMemo(() => new Map(conversations.map((chat) => [chat.id, chat])), [conversations]);
  // Never show text from a chat that is locked on this device, or from one the person deleted.
  const hits = useMemo(
    () =>
      (settled && result ? result.items : []).filter((hit) => {
        const chat = byId.get(hit.chatId);
        return chat && !chat.deleted && !isChatLockEnabled(hit.chatId);
      }),
    [settled, result, byId]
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
    router.push(`${chatHref(chat)}?message=${encodeURIComponent(hit._id)}`);
    onClose();
  };

  const trimmed = query.trim();
  const tooShort = trimmed.length > 0 && trimmed.length < MIN_SEARCH_LENGTH;
  const hasQuery = trimmed.length > 0;
  const nothingFound =
    hasQuery &&
    !tooShort &&
    !searching &&
    chatMatches.length === 0 &&
    hits.length === 0 &&
    !(showsMessages(filter) && result?.error);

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
        <div className="flex min-w-0 grow items-center gap-2 rounded-full px-3 py-1.5 shadow-bar dark:shadow-bar-dark">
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

      <div role="group" aria-label="Filter results" className="flex gap-2 overflow-x-auto px-3 pb-2">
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
                  if ((event.target as HTMLElement).closest("a")) {
                    remember(trimmed);
                    onClose();
                  }
                }}
              >
                <SectionTitle>{filter === "groups" ? "Groups" : "Chats"}</SectionTitle>
                <ChatListPage filteredChats={() => chatMatches} />
              </section>
            )}

            {showsMessages(filter) && (
              <section aria-label="Messages">
                {(hits.length > 0 || searching || result?.error) && <SectionTitle>Messages</SectionTitle>}
                {hits.length > 0 && (
                  <ul>
                    {hits.map((hit) => {
                      const chat = byId.get(hit.chatId)!;
                      const mine = hit.sender.id === userId;
                      const who = mine ? "You" : (hit.sender.name || hit.sender.username || "").split(" ")[0];
                      const text = hit.messageType === "Markdown" ? plainPreview(hit.content) : hit.content;
                      return (
                        <li key={hit._id}>
                          <button
                            type="button"
                            onClick={() => openHit(hit)}
                            className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-gray-50 dark:hover:bg-zinc-900"
                          >
                            <Avatar className="mt-0.5 size-11 shrink-0">
                              <AvatarImage src={chat.displayPicture} />
                              <AvatarFallback className="capitalize">{chat.name?.slice(0, 2)}</AvatarFallback>
                            </Avatar>
                            <span className="min-w-0 grow">
                              <span className="flex items-baseline justify-between gap-2">
                                <span className="truncate font-medium">{chat.name}</span>
                                <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">
                                  {formatChatTime(hit.timestamp)}
                                </span>
                              </span>
                              <span className="line-clamp-2 text-sm text-gray-600 dark:text-gray-400">
                                {(chat.type === "Group" || mine) && who ? <span className="font-medium">{who}: </span> : null}
                                <Highlighted text={snippetAround(text, q ?? trimmed)} query={q ?? trimmed} />
                              </span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {searching && (
                  <p role="status" className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400">
                    Searching messages…
                  </p>
                )}
                {!searching && result?.error && (
                  <div role="alert" className="px-4 py-3 text-sm text-gray-600 dark:text-gray-400">
                    Couldn&apos;t search messages.{" "}
                    <button type="button" onClick={() => setRetry((n) => n + 1)} className="text-brand underline">
                      Try again
                    </button>
                  </div>
                )}
                {!searching && settled && result?.hasMore && (
                  <button
                    type="button"
                    onClick={() => void loadMore()}
                    disabled={loadingMore}
                    className="mx-4 my-2 rounded-full px-4 py-1.5 text-sm shadow-bar disabled:opacity-60 dark:shadow-bar-dark"
                  >
                    {loadingMore ? "Loading…" : "Show more"}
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
