"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { Statuser } from "@/components/VerificationComponent";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import type { PaginationMeta } from "@/lib/apiPagination";
import { fetchUsersSearchPage } from "@/lib/getStatus";
import type { UserData } from "@/lib/types/user";

const PAGE = 20;

type State = {
  /** The query these rows belong to; while it differs from the current one, we are loading. */
  query: string;
  users: UserData[];
  pagination: PaginationMeta | null;
  error: boolean;
  loadingMore: boolean;
};

/** People matching a search, as a list of profiles with "load more". */
export function PeopleSearchResults({ query }: { query: string }) {
  const q = query.trim();
  const [state, setState] = useState<State | null>(null);

  useEffect(() => {
    if (!q) return;
    let cancelled = false;
    fetchUsersSearchPage(q, 0, PAGE)
      .then((page) => {
        if (!cancelled) {
          setState({ query: q, users: page.data as unknown as UserData[], pagination: page.pagination, error: false, loadingMore: false });
        }
      })
      .catch(() => {
        if (!cancelled) setState({ query: q, users: [], pagination: null, error: true, loadingMore: false });
      });
    return () => {
      cancelled = true;
    };
  }, [q]);

  const current = state && state.query === q ? state : null;

  const loadMore = useCallback(async () => {
    if (!current?.pagination?.hasMore || current.loadingMore) return;
    const skip = current.pagination.skip + current.pagination.limit;
    setState({ ...current, loadingMore: true });
    try {
      const page = await fetchUsersSearchPage(q, skip, PAGE);
      setState((prev) =>
        prev && prev.query === q
          ? { ...prev, users: [...prev.users, ...(page.data as unknown as UserData[])], pagination: page.pagination, loadingMore: false }
          : prev
      );
    } catch {
      setState((prev) => (prev && prev.query === q ? { ...prev, loadingMore: false, error: true } : prev));
    }
  }, [current, q]);

  if (!q) {
    return <p className="px-6 py-16 text-center text-sm text-zinc-500">Enter a name or username above to find people.</p>;
  }
  if (!current) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-24 text-zinc-500">
        <Loader2 className="size-8 animate-spin text-zinc-400" />
        <span className="text-sm">Loading…</span>
      </div>
    );
  }
  if (current.users.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
        <p className="text-base font-medium text-zinc-800 dark:text-zinc-100">{current.error ? "Something went wrong" : "No people found"}</p>
        {current.error ? null : <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">Nobody matched this search yet.</p>}
      </div>
    );
  }

  return (
    <>
      <ul>
        {current.users.map((user) => (
          <li key={String(user._id)}>
            <Link
              href={`/${user.username}`}
              className="flex items-center gap-3 border-b border-zinc-200/80 px-4 py-3 hover:bg-zinc-100/80 dark:border-zinc-800 dark:hover:bg-zinc-900"
            >
              <Avatar className="size-11 shrink-0">
                <AvatarImage src={user.displayPicture} alt="" />
                <AvatarFallback className="text-xs">{user.username?.slice(0, 2).toUpperCase()}</AvatarFallback>
              </Avatar>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1">
                  <span className="truncate font-semibold text-zinc-900 dark:text-zinc-50">{user.name || user.username}</span>
                  {user.verified ? <Statuser userId={user._id} className="size-4 shrink-0" /> : null}
                </span>
                <span className="block truncate text-sm text-zinc-500">@{user.username}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {current.pagination?.hasMore ? (
        <div className="mt-6 flex justify-center">
          <Button variant="outline" className="rounded-full px-8" disabled={current.loadingMore} onClick={() => void loadMore()}>
            {current.loadingMore ? (
              <>
                <Loader2 className="mr-2 size-4 animate-spin" />
                Loading…
              </>
            ) : (
              "Load more"
            )}
          </Button>
        </div>
      ) : null}
    </>
  );
}
