"use client";

import {
  ArrowLeft,
  AtSign,
  Bell,
  Heart,
  Loader2,
  type LucideIcon,
  MessageCircle,
  Settings,
  UserCheck,
  UserPlus,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { useSocket } from "@/app/providers/SocketProvider";
import { useUser } from "@/app/providers/UserProvider";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Statuser } from "@/components/VerificationComponent";
import { useNavigateWithHistory } from "@/hooks/useNavigateWithHistory";
import type { PaginationMeta } from "@/lib/apiPagination";
import { rememberedNotifications, rememberNotifications } from "@/lib/notificationMemory";
import {
  formatNotificationText,
  matchesNotificationTab,
  mergeNotificationGroup,
  removeActorFromGroups,
  type NotificationNewEvent,
  type NotificationRemovedEvent,
} from "@/lib/notificationGroups";
import type { NotificationGroup, NotificationTab } from "@/lib/types/type";
import { cn, updateLiveTime } from "@/lib/utils";
import { loadFeed, saveFeed, type FeedKey } from "@/lib/feedCache";
import { useAppDispatch } from "@/redux/hooks";
import { resetUnread, setUnreadCount } from "@/redux/notificationSlice";

const PAGE_LIMIT = 30;
const TABS: { value: NotificationTab; label: string }[] = [
  { value: "all", label: "All" },
  { value: "mentions", label: "Mentions" },
  { value: "verified", label: "Verified" },
];

interface NotificationListResponse {
  data?: NotificationGroup[];
  pagination?: PaginationMeta;
  unreadCount?: number;
}

interface ReadResponse {
  success?: boolean;
  unreadCount?: number;
}

function isNotificationTab(value: string): value is NotificationTab {
  return TABS.some((tab) => tab.value === value);
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

/** The small badge on an avatar that says what kind of notification it is. */
const BADGES: Record<NotificationGroup["type"], { Icon: LucideIcon; className: string }> = {
  like: { Icon: Heart, className: "bg-red-500" },
  comment: { Icon: MessageCircle, className: "bg-sky-500" },
  follow: { Icon: UserPlus, className: "bg-emerald-500" },
  follow_request: { Icon: UserPlus, className: "bg-amber-500" },
  follow_accepted: { Icon: UserCheck, className: "bg-emerald-500" },
  team_invite: { Icon: UserPlus, className: "bg-amber-500" },
  affiliation_invite: { Icon: UserPlus, className: "bg-amber-500" },
  mention: { Icon: AtSign, className: "bg-amber-500" },
};
const FALLBACK_BADGE = { Icon: Bell, className: "bg-zinc-500" };

const rowHover = "hover:bg-black/3 focus-visible:bg-black/3 dark:hover:bg-white/5 dark:focus-visible:bg-white/5";

/**
 * The sentence, with the verified badge held to its last word: a badge that wraps onto a line of its
 * own looks like a mistake, so the last word and the badge move down together (`nowrap`).
 */
function NotificationSentence({ text, verifiedId }: { text: string; verifiedId?: string }) {
  if (!verifiedId) return <p className="font-medium text-foreground">{text}</p>;
  const lastWord = text.lastIndexOf(" ") + 1;
  return (
    <p className="font-medium text-foreground">
      {text.slice(0, lastWord)}
      <span className="whitespace-nowrap">
        {text.slice(lastWord)}
        <Statuser userId={verifiedId} className="ml-1 inline-block size-4 align-text-bottom" />
      </span>
    </p>
  );
}

function NotificationRow({ group, isNew }: { group: NotificationGroup; isNew: boolean }) {
  const actor = group.actors[0];
  const verifiedId = group.actors.find((item) => item.verified)?.id;
  const { Icon, className: badgeColor } = BADGES[group.type] ?? FALLBACK_BADGE;

  return (
    <li>
      <Link
        href={group.url}
        className={cn(
          "flex items-start gap-3 border-b border-border/70 px-4 py-3 outline-hidden transition-colors",
          rowHover,
          isNew && "bg-brand/5"
        )}
      >
        <div className="relative shrink-0">
          <Avatar className="size-10">
            {actor?.displayPicture ? (
              <AvatarImage src={actor.displayPicture} alt={actor.name} />
            ) : null}
            <AvatarFallback className="text-xs font-semibold">
              {initials(actor?.name ?? actor?.username ?? "")}
            </AvatarFallback>
          </Avatar>
          <span
            aria-hidden
            className={cn(
              "absolute -bottom-0.5 -right-0.5 grid size-[18px] place-items-center rounded-full text-white ring-2 ring-white dark:ring-zinc-900",
              badgeColor
            )}
          >
            <Icon className={cn("size-2.5", group.type === "like" && "fill-current")} strokeWidth={2.5} />
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <NotificationSentence text={formatNotificationText(group)} verifiedId={verifiedId} />
          {group.snippet && (
            <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{group.snippet}</p>
          )}
          <p className="mt-1 text-xs text-muted-foreground">
            {updateLiveTime("getlivetime", group.latestAt)}
          </p>
        </div>
        {isNew && (
          <span
            role="img"
            className="mt-2 size-2 shrink-0 rounded-full bg-brand"
            aria-label="Unread notification"
          />
        )}
      </Link>
    </li>
  );
}

function SkeletonRows() {
  return (
    <div aria-label="Loading notifications">
      {[0, 1, 2, 3, 4, 5].map((key) => (
        <div key={key} className="flex items-start gap-3 border-b border-border/70 px-4 py-3">
          <Skeleton className="size-10 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2 pt-1">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function NotificationPage() {
  const router = useRouter();
  const navigate = useNavigateWithHistory();
  const socket = useSocket();
  const dispatch = useAppDispatch();
  const { userdata } = useUser();
  const userId = userdata?._id ?? "";
  const userIdRef = useRef(userId);
  useEffect(() => {
    userIdRef.current = userId;
  }, [userId]);

  const [tab, setTab] = useState<NotificationTab>("all");
  const [groups, setGroups] = useState<NotificationGroup[]>(() => rememberedNotifications(userId, "all") ?? []);
  const [loading, setLoading] = useState(() => !rememberedNotifications(userId, "all"));
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  // Groups that were unread when this visit loaded them. The inbox is marked read on the server as
  // soon as it opens (that clears the badge in the nav), but what was new stays marked for as long as
  // the page is open, across tabs and "Load more", so there is something to see.
  const [newKeys, setNewKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [offlineCopy, setOfflineCopy] = useState(false);

  const nextSkipRef = useRef(0);
  const requestIdRef = useRef(0);
  const tabRef = useRef<NotificationTab>("all");
  const openedAtRef = useRef(new Date().toISOString());
  const markedReadRef = useRef(false);

  useEffect(() => {
    tabRef.current = tab;
  }, [tab]);

  const markRead = useCallback(async () => {
    if (markedReadRef.current) return;
    markedReadRef.current = true;

    const openedAt = openedAtRef.current;

    try {
      const response = await fetch("/api/notifications/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ before: openedAt }),
      });
      if (!response.ok) {
        markedReadRef.current = false;
        return;
      }

      const body = (await response.json()) as ReadResponse;
      if (typeof body.unreadCount === "number") dispatch(setUnreadCount(body.unreadCount));
      else dispatch(resetUnread());
    } catch {
      // Offline: try again the next time a list loads.
      markedReadRef.current = false;
    }
  }, [dispatch]);

  const loadPage = useCallback(
    async (targetTab: NotificationTab, append: boolean): Promise<boolean> => {
      const requestId = ++requestIdRef.current;
      const skip = append ? nextSkipRef.current : 0;

      // Seen before: show that list and refresh behind it, instead of a skeleton.
      const remembered = append ? undefined : rememberedNotifications(userIdRef.current, targetTab);
      if (append) setLoadingMore(true);
      else if (remembered) {
        setGroups(remembered);
        setLoading(false);
      } else setLoading(true);
      setError(null);
      setOfflineCopy(false);

      try {
        const params = new URLSearchParams({
          tab: targetTab,
          skip: String(skip),
          limit: String(PAGE_LIMIT),
        });
        const response = await fetch(`/api/notifications?${params.toString()}`, {
          credentials: "include",
          cache: "no-store",
        });

        if (response.status === 401) {
          router.push("/accounts/login");
          return false;
        }
        if (!response.ok) throw new Error("Could not load notifications.");

        const body = (await response.json()) as NotificationListResponse;
        if (requestId !== requestIdRef.current) return false;

        const chunk = body.data ?? [];
        if (!append) {
          // Saved as read: the inbox is marked read right after this, so a later offline visit
          // has nothing new to point at.
          const asRead = chunk.map((item) => (item.unread ? { ...item, unread: false } : item));
          rememberNotifications(userIdRef.current, targetTab, asRead);
          void saveFeed(
            `notifications:${targetTab}` as FeedKey,
            userIdRef.current,
            asRead,
            { ...(body.pagination as PaginationMeta) }
          );
        }
        const fresh = chunk.filter((item) => item.unread).map((item) => item.groupKey);
        if (fresh.length > 0) setNewKeys((prev) => new Set([...prev, ...fresh]));
        setGroups((prev) => (append ? [...prev, ...chunk] : chunk));
        nextSkipRef.current = skip + chunk.length;
        setHasMore(Boolean(body.pagination?.hasMore));
        if (typeof body.unreadCount === "number") {
          dispatch(setUnreadCount(body.unreadCount));
        }

        return true;
      } catch {
        if (requestId !== requestIdRef.current) return false;
        // Offline or the server is unreachable: show the last list this device saw.
        if (!append) {
          const saved = await loadFeed<NotificationGroup>(
            `notifications:${targetTab}` as FeedKey,
            userIdRef.current
          );
          if (requestId !== requestIdRef.current) return false;
          if (saved) {
            setGroups(saved.data);
            nextSkipRef.current = saved.data.length;
            setHasMore(false);
            setOfflineCopy(true);
            return false;
          }
        }
        if (requestId === requestIdRef.current) {
          setError(
            typeof navigator !== "undefined" && !navigator.onLine
              ? "You're offline. Notifications will load when you reconnect."
              : "Could not load notifications."
          );
          if (!append) {
            setGroups([]);
            setHasMore(false);
          }
        }
        return false;
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [dispatch, router]
  );

  useEffect(() => {
    openedAtRef.current = new Date().toISOString();
    markedReadRef.current = false;
    let cancelled = false;

    // Initial load; mark-read happens after the first page resolves so the
    // fetched rows still show their unread state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadPage("all", false).then((ok) => {
      if (ok && !cancelled) markRead();
    });

    return () => {
      cancelled = true;
    };
  }, [loadPage, markRead]);

  // The first load can finish before the signed-in user is known (offline, the user comes from the
  // saved copy a moment later). If it failed, try again once we know whose saved list to show.
  const failedRef = useRef(false);
  useEffect(() => {
    failedRef.current = !!error && !offlineCopy;
  }, [error, offlineCopy]);
  useEffect(() => {
    if (userId && failedRef.current) loadPage(tabRef.current, false);
  }, [userId, loadPage]);

  const handleTabChange = (value: string) => {
    if (!isNotificationTab(value) || value === tabRef.current) return;

    setTab(value);
    tabRef.current = value;
    nextSkipRef.current = 0;
    setHasMore(false);
    loadPage(value, false);
  };

  const handleLoadMore = () => {
    if (!hasMore || loadingMore || loading) return;
    loadPage(tabRef.current, true);
  };

  useEffect(() => {
    if (!socket) return;

    const handleNew = (payload: NotificationNewEvent) => {
      const notification = payload?.notification;
      if (!notification?.groupKey) return;

      if (typeof payload.unreadCount === "number") {
        dispatch(setUnreadCount(payload.unreadCount));
      }

      if (!matchesNotificationTab({ type: notification.type, verified: notification.actor?.verified }, tabRef.current)) {
        return;
      }

      setGroups((prev) => mergeNotificationGroup(prev, payload));
      setError(null);
    };

    const handleRemoved = (payload: NotificationRemovedEvent) => {
      if (!payload?.groupKey) return;

      if (typeof payload.unreadCount === "number") {
        dispatch(setUnreadCount(payload.unreadCount));
      }

      setGroups((prev) => removeActorFromGroups(prev, payload));
    };

    const handleConnect = () => {
      nextSkipRef.current = 0;
      loadPage(tabRef.current, false).then((ok) => {
        if (ok) void markRead();
      });
    };

    socket.on("notification:new", handleNew);
    socket.on("notification:removed", handleRemoved);
    socket.on("connect", handleConnect);

    return () => {
      socket.off("notification:new", handleNew);
      socket.off("notification:removed", handleRemoved);
      socket.off("connect", handleConnect);
    };
  }, [dispatch, loadPage, markRead, socket]);

  const emptyMessage =
    tab === "mentions"
      ? "No mentions yet."
      : tab === "verified"
        ? "No notifications from verified accounts yet."
        : "You're all caught up.";
  const emptyHint =
    tab === "mentions"
      ? "When someone @mentions you, it will show up here."
      : tab === "verified"
        ? "Activity from verified accounts will show up here."
        : "Likes, replies, follows and mentions will show up here.";

  return (
    <div className="h-screen max-h-screen w-full overflow-auto bg-white text-foreground dark:bg-zinc-950">
      <header className="sticky top-0 z-10 border-b border-border/70 bg-white/90 backdrop-blur-md dark:bg-zinc-950/90">
        <div className="flex items-center gap-2 px-2 py-2">
          <button
            type="button"
            aria-label="Go back"
            className="grid size-10 shrink-0 place-items-center rounded-full outline-hidden hover:bg-black/5 focus-visible:ring-2 focus-visible:ring-brand/60 dark:hover:bg-white/10"
            onClick={() => navigate()}
          >
            <ArrowLeft className="size-5" />
          </button>
          <h1 className="text-lg font-semibold tracking-tight">Notifications</h1>
          <Link
            href="/notifications/settings"
            aria-label="Notification settings"
            className="ml-auto grid size-10 shrink-0 place-items-center rounded-full text-muted-foreground outline-hidden hover:bg-black/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/60 dark:hover:bg-white/10"
          >
            <Settings className="size-5" />
          </Link>
        </div>

        <div>
          <Tabs value={tab} onValueChange={handleTabChange}>
            <TabsList className="grid h-auto w-full grid-cols-3 rounded-none bg-transparent p-0">
              {TABS.map((item) => (
                <TabsTrigger
                  key={item.value}
                  value={item.value}
                  className={cn(
                    "relative h-11 rounded-none px-3 text-sm text-muted-foreground",
                    "hover:bg-black/3 dark:hover:bg-white/5",
                    "focus-visible:ring-inset focus-visible:ring-offset-0",
                    "data-active:bg-transparent data-active:font-semibold data-active:text-foreground data-active:shadow-none",
                    // The underline under the open tab.
                    "after:absolute after:bottom-0 after:left-1/2 after:h-[3px] after:w-10 after:-translate-x-1/2 after:rounded-full after:bg-brand after:opacity-0 data-active:after:opacity-100"
                  )}
                >
                  {item.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
      </header>

      <main className="pb-28">
        {offlineCopy && !loading && (
          <p
            className="border-b border-border/70 bg-muted/60 px-4 py-2 text-center text-xs text-muted-foreground"
            role="status"
          >
            You&apos;re offline. Showing what was saved on this device.
          </p>
        )}

        <div className="sm:text-sm">
          {loading ? (
            <SkeletonRows />
          ) : error ? (
            <div className="flex flex-col items-center px-6 py-20 text-center">
              <p className="text-muted-foreground">{error}</p>
              <Button className="mt-4" variant="outline" onClick={() => loadPage(tabRef.current, false)}>
                Retry
              </Button>
            </div>
          ) : groups.length === 0 ? (
            <div className="flex flex-col items-center px-6 py-20 text-center">
              <span className="grid size-14 place-items-center rounded-full bg-muted text-muted-foreground">
                <Bell size={26} aria-hidden />
              </span>
              <p className="mt-4 text-base font-semibold text-foreground">{emptyMessage}</p>
              <p className="mt-1 max-w-xs text-sm text-muted-foreground">{emptyHint}</p>
            </div>
          ) : (
            <>
              <ul>
                {groups.map((group) => (
                  <NotificationRow
                    key={group.groupKey}
                    group={group}
                    isNew={group.unread || newKeys.has(group.groupKey)}
                  />
                ))}
              </ul>
              {hasMore && (
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={handleLoadMore}
                  className={cn(
                    "flex w-full items-center justify-center gap-2 py-4 text-sm font-medium text-brand outline-hidden disabled:opacity-60",
                    rowHover
                  )}
                >
                  {loadingMore ? <Loader2 size={16} className="animate-spin" /> : null}
                  Load more
                </button>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
