"use client";

import { ArrowLeft, Check, Clock, Loader2, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "@/lib/toast";

import { useUser } from "@/app/providers/UserProvider";
import { Statuser } from "@/components/VerificationComponent";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { PaginationMeta } from "@/lib/apiPagination";
import { submitFollowUpdate } from "@/lib/followApi";
import type { UserData } from "@/lib/types/user";
import { cn } from "@/lib/utils";

type ConnectionTab = "followers" | "following";

type ConnectionsResponse = {
  data?: UserData[];
  pagination?: PaginationMeta;
  message?: string;
};

const PAGE_LIMIT = 20;
const emptyPagination: PaginationMeta = { skip: 0, limit: PAGE_LIMIT, hasMore: false };

function initials(user: UserData) {
  const first = user.firstname?.[0] ?? user.name?.[0] ?? user.username?.[0] ?? "";
  const last = user.lastname?.[0] ?? "";
  return `${first}${last}`.toUpperCase();
}

export default function ConnectionsClient({
  username,
  initialTab,
}: {
  username: string;
  initialTab: ConnectionTab;
}) {
  const router = useRouter();
  const { userdata } = useUser();
  const viewerId = userdata?._id ? String(userdata._id) : "";

  const [activeTab, setActiveTab] = useState<ConnectionTab>(initialTab);
  const [rows, setRows] = useState<UserData[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>(emptyPagination);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [updatingId, setUpdatingId] = useState("");

  const fetchConnections = useCallback(
    async (tab: ConnectionTab, skip: number, append = false) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setRows([]);
        setPagination(emptyPagination);
      }
      setError("");

      try {
        const res = await fetch(
          `/api/users/${encodeURIComponent(username)}/connections?type=${tab}&skip=${skip}&limit=${PAGE_LIMIT}`,
          { credentials: "include", cache: "no-store" }
        );
        const body = (await res.json().catch(() => ({}))) as ConnectionsResponse;

        if (!res.ok) {
          setError(body.message || "Could not load this list.");
          return;
        }

        const nextRows = body.data ?? [];
        setRows((prev) => (append ? [...prev, ...nextRows] : nextRows));
        setPagination(body.pagination ?? emptyPagination);
      } catch {
        setError("Could not load this list.");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [username]
  );

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    void fetchConnections(activeTab, 0);
  }, [activeTab, fetchConnections]);

  const handleTabChange = (value: string) => {
    const nextTab: ConnectionTab = value === "following" ? "following" : "followers";
    setActiveTab(nextTab);
    router.replace(`/${username}/connections?tab=${nextTab}`, { scroll: false });
  };

  const loadMore = () => {
    if (!pagination.hasMore || loadingMore) return;
    void fetchConnections(activeTab, pagination.skip + pagination.limit, true);
  };

  const handleFollow = async (target: UserData, follow: boolean) => {
    if (!viewerId || updatingId) return;

    setUpdatingId(String(target._id));
    
    // Optimistic update
    const previousState = target.isFollowing;
    const previousRequested = target.isRequested;
    const patchRow = (patch: Partial<UserData>) =>
      setRows((prev) => prev.map((row) => (String(row._id) === String(target._id) ? { ...row, ...patch } : row)));
    // A private account answers with a request, so "Following" waits for the server.
    if (!(follow && target.isPrivate)) patchRow({ isFollowing: follow, isRequested: false });

    try {
      const res = await submitFollowUpdate({
        followerId: viewerId,
        followedId: String(target._id),
        follow,
      });

      if (!res.ok) {
        // Revert optimistic update
        patchRow({ isFollowing: previousState, isRequested: previousRequested });
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        toast.error(body.message || "Could not update follow status");
        return;
      }
      // A private account got a request, not a follow: the row says "Requested" until it answers.
      const outcome = (await res.json().catch(() => ({}))) as { requested?: boolean };
      if (outcome.requested) {
        patchRow({ isFollowing: false, isRequested: true });
        toast.success("Follow request sent");
      }
    } catch {
      // Revert optimistic update on error
      patchRow({ isFollowing: previousState, isRequested: previousRequested });
      toast.error("Could not update follow status");
    } finally {
      setUpdatingId("");
    }
  };

  const emptyCopy =
    activeTab === "followers"
      ? `@${username} does not have any followers yet.`
      : `@${username} is not following anyone yet.`;

  return (
    <div className="h-screen max-h-screen w-full overflow-auto">
      <div className="sticky top-0 z-20 flex h-14 w-full items-center gap-3 border-b bg-white/80 px-3 backdrop-blur-lg dark:border-zinc-800 dark:bg-black/70">
        <button
          type="button"
          onClick={() => router.back()}
          aria-label="Go back"
          className="flex size-9 items-center justify-center rounded-full text-gray-700 transition-colors hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-zinc-800"
        >
          <ArrowLeft className="size-5" />
        </button>
        <Link href={`/${username}`} className="min-w-0">
          <p className="truncate font-semibold leading-tight dark:text-white">Connections</p>
          <p className="truncate text-xs text-gray-600 dark:text-gray-400">@{username}</p>
        </Link>
      </div>

      {/* Same pills as the chat list and the profile tabs. */}
      <div role="tablist" className="flex gap-2 border-b px-3 py-2 dark:border-zinc-800 dark:text-slate-200">
        {(["followers", "following"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            onClick={() => handleTabChange(tab)}
            className={cn(
              "flex-1 cursor-pointer rounded-full py-1 text-sm capitalize shadow-bar dark:shadow-bar-dark",
              activeTab === tab && "bg-brand text-white"
            )}
          >
            {tab}
          </button>
        ))}
      </div>

      <div className="divide-y divide-gray-100 dark:divide-gray-900">
        {loading ? (
          Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="flex items-center gap-3 px-4 py-3">
              <Skeleton className="size-12 rounded-full" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-28" />
              </div>
              <Skeleton className="h-9 w-24 rounded-full" />
            </div>
          ))
        ) : error ? (
          <div className="px-4 py-12 text-center text-sm text-gray-600 dark:text-gray-400">
            {error}
          </div>
        ) : rows.length === 0 ? (
          <div className="px-4 py-12 text-center text-sm text-gray-600 dark:text-gray-400">
            {emptyCopy}
          </div>
        ) : (
          rows.map((user) => {
            const rowId = String(user._id);
            const isSelf = viewerId === rowId;
            const canFollow = Boolean(viewerId) && !isSelf;
            const isUpdating = updatingId === rowId;

            return (
              <div key={rowId} className="flex items-center gap-3 px-4 py-3">
                <Link href={`/${user.username}`} className="flex min-w-0 flex-1 items-center gap-3">
                  <Avatar className="size-12">
                    <AvatarImage src={user.displayPicture || ""} alt="" />
                    <AvatarFallback>{initials(user)}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <p className="flex min-w-0 items-center gap-1 font-semibold text-gray-950 dark:text-white">
                      <span className="truncate">{user.name || user.username}</span>
                      {user.verified ? <Statuser userId={user._id} className="size-4 shrink-0" /> : null}
                    </p>
                    <p className="truncate text-sm text-gray-600 dark:text-gray-400">
                      @{user.username}
                    </p>
                    {user.bio ? (
                      <p className="mt-0.5 line-clamp-1 text-sm text-gray-800 dark:text-gray-300">
                        {user.bio}
                      </p>
                    ) : null}
                  </div>
                </Link>

                {canFollow ? (
                  <Button
                    type="button"
                    disabled={isUpdating}
                    variant={user.isFollowing || user.isRequested ? "outline" : "default"}
                    onClick={() => handleFollow(user, !(user.isFollowing || user.isRequested))}
                    className={cn(
                      "h-9 rounded-full px-4",
                      !(user.isFollowing || user.isRequested) && "bg-brand text-white hover:bg-brand/90"
                    )}
                  >
                    {isUpdating ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : user.isFollowing ? (
                      <Check className="size-4" />
                    ) : user.isRequested ? (
                      <Clock className="size-4" />
                    ) : (
                      <Plus className="size-4" />
                    )}
                    <span>{user.isFollowing ? "Following" : user.isRequested ? "Requested" : "Follow"}</span>
                  </Button>
                ) : null}
              </div>
            );
          })
        )}
      </div>

      {!loading && !error && pagination.hasMore ? (
        <div className="px-4 py-4">
          <Button
            type="button"
            variant="outline"
            onClick={loadMore}
            disabled={loadingMore}
            className="w-full rounded-full"
          >
            {loadingMore ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            {loadingMore ? "Loading..." : "Load more"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
