"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { PaginationMeta } from "@/lib/apiPagination";
import { normalizePeopleQuery } from "@/lib/composeChat";
import { fetchUsersSearchPage } from "@/lib/getStatus";
import type { UserData } from "@/lib/types/user";

const PAGE_SIZE = 15;
const DEBOUNCE_MS = 250;

/**
 * Searching for people as you type: waits for a pause in typing, ignores answers that arrive after
 * a newer search began, and pages through longer result lists. `exclude` is your own username.
 */
export function usePeopleSearch(exclude?: string, search = fetchUsersSearchPage) {
  const [input, setInput] = useState("");
  const [results, setResults] = useState<UserData[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [paging, setPaging] = useState<PaginationMeta | null>(null);
  const [error, setError] = useState(false);
  /** The search the results belong to; empty when there is none. */
  const [searched, setSearched] = useState("");

  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Bumped by every new search, so an older answer can tell it is out of date. */
  const generation = useRef(0);
  const searchRef = useRef(search);
  const excludeRef = useRef(exclude);
  useEffect(() => {
    searchRef.current = search;
    excludeRef.current = exclude;
  });
  useEffect(() => () => clearTimeout(timer.current), []);

  const visible = useCallback(
    (rows: Record<string, unknown>[]) =>
      (rows as unknown as UserData[]).filter((u) => u.username !== excludeRef.current),
    []
  );

  const run = useCallback(
    async (query: string, mine: number) => {
      try {
        const page = await searchRef.current(query, 0, PAGE_SIZE);
        if (mine !== generation.current) return;
        setResults(visible(page.data));
        setPaging(page.pagination);
        setSearched(query);
        setError(false);
      } catch {
        if (mine !== generation.current) return;
        setResults([]);
        setPaging(null);
        setError(true);
      } finally {
        if (mine === generation.current) setLoading(false);
      }
    },
    [visible]
  );

  const onInput = useCallback(
    (raw: string) => {
      setInput(raw);
      clearTimeout(timer.current);
      const query = normalizePeopleQuery(raw);
      const mine = ++generation.current;
      setError(false);
      if (query === "") {
        setResults([]);
        setPaging(null);
        setSearched("");
        setLoading(false);
        return;
      }
      setLoading(true);
      timer.current = setTimeout(() => void run(query, mine), DEBOUNCE_MS);
    },
    [run]
  );

  const loadMore = useCallback(async () => {
    if (!paging?.hasMore || loading || loadingMore || searched === "") return;
    const mine = generation.current;
    setLoadingMore(true);
    try {
      const page = await searchRef.current(searched, paging.skip + paging.limit, paging.limit);
      if (mine !== generation.current) return;
      setResults((prev) => {
        const have = new Set(prev.map((u) => String(u._id)));
        return [...prev, ...visible(page.data).filter((u) => !have.has(String(u._id)))];
      });
      setPaging(page.pagination);
    } catch {
      if (mine === generation.current) setError(true);
    } finally {
      setLoadingMore(false);
    }
  }, [paging, loading, loadingMore, searched, visible]);

  const retry = useCallback(() => {
    const query = normalizePeopleQuery(input);
    if (query === "") return;
    const mine = ++generation.current;
    setError(false);
    setLoading(true);
    void run(query, mine);
  }, [input, run]);

  return {
    input,
    onInput,
    results,
    /** A search is waiting to run or running. */
    loading,
    loadingMore,
    hasMore: Boolean(paging?.hasMore),
    loadMore,
    /** The last search failed. */
    error,
    retry,
    /** The search finished and found nobody. */
    empty: searched !== "" && !loading && !error && results.length === 0,
    /** There is something typed that can be searched for. */
    active: normalizePeopleQuery(input) !== "",
  };
}
