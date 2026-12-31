"use client";
import Link from "next/link";
import React, { useCallback, useEffect, useState } from "react";

import { SettingsHeader } from "@/components/settings/SettingsUI";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Statuser } from "@/components/VerificationComponent";
import { toast } from "@/lib/toast";

type Requester = { _id: string; username: string; name: string; displayPicture: string; verified: boolean; time: string };
type Page = { data: Requester[]; pagination: { hasMore: boolean; skip: number; limit: number } };

async function loadPage(skip: number): Promise<Page> {
  const res = await fetch(`/api/follow-requests?skip=${skip}&limit=30`, { credentials: "include", cache: "no-store" });
  if (!res.ok) throw new Error("Couldn't load your follow requests. Try again.");
  return res.json();
}

export default function FollowRequestsPage() {
  const [people, setPeople] = useState<Requester[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    loadPage(0)
      .then((page) => {
        if (!alive) return;
        setPeople(page.data);
        setHasMore(page.pagination.hasMore);
        setLoading(false);
      })
      .catch((e) => {
        if (!alive) return;
        setError(e instanceof Error ? e.message : "Couldn't load your follow requests.");
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const loadMore = useCallback(async () => {
    try {
      const page = await loadPage(people.length);
      setPeople((prev) => [...prev, ...page.data.filter((p) => !prev.some((q) => q._id === p._id))]);
      setHasMore(page.pagination.hasMore);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't load more.");
    }
  }, [people.length]);

  const answer = async (person: Requester, action: "accept" | "reject") => {
    if (busy) return;
    setBusy(person._id);
    try {
      const res = await fetch("/api/follow-requests", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requesterId: person._id, action }),
      });
      // 404 means it was already taken back or answered elsewhere: the row is gone either way.
      if (!res.ok && res.status !== 404) {
        const body = await res.json().catch(() => ({}));
        toast.error(body.message || "Something went wrong");
        return;
      }
      setPeople((prev) => prev.filter((p) => p._id !== person._id));
      if (res.ok) toast(action === "accept" ? `@${person.username} now follows you` : `Rejected @${person.username}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="max-h-screen w-full overflow-auto">
      <SettingsHeader title="Follow requests" backTo="/general" />
      <main className="mx-auto mb-20 max-w-2xl space-y-4 p-4 tablets:mb-6">
        <p className="px-1 text-sm text-gray-500 dark:text-gray-400">
          Your account is private, so people need your approval to follow you and see your posts.
        </p>
        {loading ? (
          <div className="space-y-3" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-16 w-full rounded-2xl" />
            ))}
          </div>
        ) : error ? (
          <div role="alert" className="rounded-2xl border p-4 text-sm dark:border-zinc-800">
            {error}
          </div>
        ) : people.length === 0 ? (
          <p className="rounded-2xl border p-6 text-center text-sm text-gray-500 dark:border-zinc-800 dark:text-gray-400">
            No one is waiting for your approval.
          </p>
        ) : (
          <>
            <ul className="divide-y overflow-hidden rounded-2xl border bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
              {people.map((person) => (
                <li key={person._id} className="flex items-center gap-3 px-4 py-3">
                  <Link href={`/${person.username}`} className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar className="size-11">
                      <AvatarImage src={person.displayPicture} alt="" />
                      <AvatarFallback>{(person.name || "?").charAt(0).toUpperCase()}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="flex items-center gap-1 font-semibold">
                        <span className="truncate">{person.name}</span>
                        {person.verified && <Statuser userId={person._id} className="size-4 shrink-0" />}
                      </p>
                      <p className="truncate text-sm text-gray-500 dark:text-gray-400">@{person.username}</p>
                    </div>
                  </Link>
                  <Button size="sm" disabled={busy === person._id} onClick={() => void answer(person, "accept")} aria-label={`Accept @${person.username}`}>
                    Accept
                  </Button>
                  <Button variant="outline" size="sm" disabled={busy === person._id} onClick={() => void answer(person, "reject")} aria-label={`Reject @${person.username}`}>
                    Reject
                  </Button>
                </li>
              ))}
            </ul>
            {hasMore && (
              <Button variant="outline" className="w-full" onClick={() => void loadMore()}>
                Load more
              </Button>
            )}
          </>
        )}
      </main>
    </div>
  );
}
