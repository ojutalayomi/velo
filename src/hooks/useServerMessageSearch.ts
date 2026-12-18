"use client";

import { useCallback, useState } from "react";
import { useEffect } from "react";
import { useDebounceValue } from "usehooks-ts";

import type { MessageHit } from "@/lib/chatSearch";
import { normalizeSearchQuery } from "@/lib/searchText";

type Results = { q: string; chatId: string; items: MessageHit[]; hasMore: boolean; nextSkip: number; error: boolean };
type Page = { results: MessageHit[]; hasMore: boolean; nextSkip: number };

export const SEARCH_DEBOUNCE_MS = 300;

const url = (q: string, chatId: string, skip?: number) =>
  `/api/chats/search?q=${encodeURIComponent(q)}${chatId ? `&chatId=${encodeURIComponent(chatId)}` : ""}${skip ? `&skip=${skip}` : ""}`;

/**
 * The server half of message search: what the browser hasn't loaded. Waits for a pause in typing,
 * drops answers to questions that are no longer asked, and pages ("Show more"). Pass `chatId` to
 * search one chat. Failing (offline) is a state, not an exception: the caller still has its own
 * local hits to show.
 */
export function useServerMessageSearch(query: string, { chatId = "", enabled = true } = {}) {
  const [debounced] = useDebounceValue(query, SEARCH_DEBOUNCE_MS);
  const q = normalizeSearchQuery(debounced);
  const active = enabled && q !== null;
  const [result, setResult] = useState<Results | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    if (!active || !q) return;
    const controller = new AbortController();
    fetch(url(q, chatId), { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data: Page) =>
        setResult({ q, chatId, items: data.results, hasMore: data.hasMore, nextSkip: data.nextSkip, error: false })
      )
      .catch(() => {
        if (controller.signal.aborted) return;
        setResult({ q, chatId, items: [], hasMore: false, nextSkip: 0, error: true });
      });
    return () => controller.abort();
  }, [q, chatId, active, retryCount]);

  const settled = active && result?.q === q && result.chatId === chatId;
  // Still waiting: typed since the last request went out, or it hasn't come back.
  const searching = enabled && normalizeSearchQuery(query) !== null && (normalizeSearchQuery(query) !== q || !settled);

  const loadMore = useCallback(async () => {
    if (!result || !result.hasMore || loadingMore || !settled) return;
    setLoadingMore(true);
    try {
      const res = await fetch(url(result.q, result.chatId, result.nextSkip));
      if (!res.ok) return;
      const data = (await res.json()) as Page;
      setResult((current) =>
        current && current.q === result.q && current.chatId === result.chatId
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
  }, [result, loadingMore, settled]);

  return {
    hits: settled && result ? result.items : [],
    searching,
    error: settled && !!result?.error,
    hasMore: settled && !!result?.hasMore,
    loadingMore,
    loadMore,
    retry: () => setRetryCount((n) => n + 1),
  };
}
