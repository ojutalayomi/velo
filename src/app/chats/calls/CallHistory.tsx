"use client";

import { ArrowLeft, Loader2, Phone, PhoneIncoming, PhoneMissed, PhoneOff, PhoneOutgoing, Plus, Video } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useOptionalCall } from "@/components/call/callContext";
import NewCallDialog from "@/components/call/NewCallDialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { callHistoryLabel, callTime, type CallHistoryItem } from "@/lib/callHistoryView";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

type Filter = "all" | "missed";
type Page = { calls: CallHistoryItem[]; nextCursor: string | null };

const TABS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "missed", label: "Missed" },
];
const DIRECTION_ICON = {
  outgoing: PhoneOutgoing,
  incoming: PhoneIncoming,
  missed: PhoneMissed,
  declined: PhoneOff,
};

async function fetchCalls(filter: Filter, before?: string | null): Promise<Page> {
  const params = new URLSearchParams();
  if (filter === "missed") params.set("filter", "missed");
  if (before) params.set("before", before);
  const res = await fetch(`/api/calls?${params.toString()}`, { credentials: "include", cache: "no-store" });
  if (!res.ok) throw new Error(`calls ${res.status}`);
  return (await res.json()) as Page;
}

function CallRow({ item }: { item: CallHistoryItem }) {
  const call = useOptionalCall();
  const isGroup = item.chatType === "Group";
  const Direction = DIRECTION_ICON[item.direction];
  const Kind = item.callType === "video" ? Video : Phone;
  const missed = item.direction === "missed";
  const kindLabel = item.callType === "video" ? "Video call" : "Voice call";

  const details = (
    <>
      <Avatar className="size-12 shrink-0">
        <AvatarImage src={item.peer.avatar} alt="" className="object-cover" />
        <AvatarFallback>{item.peer.name.slice(0, 2).toUpperCase()}</AvatarFallback>
      </Avatar>
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate font-medium", missed && "text-red-500")}>{item.peer.name}</span>
        <span className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
          <Direction className={cn("size-3.5 shrink-0", missed && "text-red-500")} aria-hidden />
          <span className="truncate">{callHistoryLabel(item)}</span>
        </span>
        <span className="block text-xs text-gray-500 dark:text-gray-400">{callTime(item.endedAt)}</span>
      </span>
    </>
  );
  const rowClass = "flex min-w-0 flex-1 items-center gap-3 rounded-xl py-2 pl-2";

  const callAgain = () => {
    if (item.people) return void call?.startPeopleCall({ callType: item.callType, people: item.people });
    if (item.chatType === "People") return;
    void call?.startCall({
      roomId: item.chatId,
      targetUserId: isGroup ? undefined : item.peer.id,
      callType: item.callType,
      chatType: item.chatType,
      peer: item.peer,
    });
  };

  return (
    <li className="flex items-center gap-1 rounded-xl pr-1 hover:bg-gray-100 dark:hover:bg-zinc-900">
      {item.available && item.chatId ? (
        <Link href={isGroup ? `/chats/group/${item.chatId}` : `/chats/${item.chatId}`} className={rowClass}>
          {details}
        </Link>
      ) : (
        <div className={rowClass}>{details}</div>
      )}
      <button
        type="button"
        disabled={!item.available || !call || call.state.status !== "idle"}
        onClick={callAgain}
        aria-label={`${kindLabel} ${item.peer.name}`}
        title={item.available ? kindLabel : "You can no longer call here"}
        className="flex size-11 shrink-0 items-center justify-center rounded-full text-brand transition-colors hover:bg-brand/10 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Kind className="size-5" />
      </button>
    </li>
  );
}

export default function CallHistory() {
  const router = useRouter();
  const call = useOptionalCall();
  const [filter, setFilter] = useState<Filter>("all");
  const [pages, setPages] = useState<Partial<Record<Filter, Page>>>({});
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [newCall, setNewCall] = useState(false);
  const inCall = !!call && call.state.status !== "idle";
  /** Goes up with every first-page load, so an older page never lands on a newer list. */
  const version = useRef(0);

  // Loads the tab, and again when a call ends, so it appears without leaving the page.
  useEffect(() => {
    if (inCall) return;
    const mine = ++version.current;
    fetchCalls(filter)
      .then((page) => {
        if (version.current !== mine) return;
        setPages((prev) => ({ ...prev, [filter]: page }));
        setFailed(false);
      })
      .catch(() => {
        if (version.current === mine) setFailed(true);
      });
  }, [filter, inCall, attempt]);

  const page = pages[filter];
  const loadMore = async () => {
    if (!page?.nextCursor || loadingMore) return;
    const mine = version.current;
    setLoadingMore(true);
    try {
      const next = await fetchCalls(filter, page.nextCursor);
      if (version.current === mine) {
        setPages((prev) => ({
          ...prev,
          [filter]: { calls: [...page.calls, ...next.calls], nextCursor: next.nextCursor },
        }));
      }
    } catch {
      toast.error("Could not load more calls");
    }
    setLoadingMore(false);
  };

  return (
    <div className="chat-screen-height z-10 flex size-full flex-1 flex-col overflow-hidden rounded-lg border-l bg-white shadow-md mobile:absolute tablets1:z-[unset] tablets1:w-auto dark:bg-zinc-950 dark:text-slate-200">
      <header className="flex min-h-12 items-center gap-4 border-b px-3 py-2">
        <button
          type="button"
          onClick={() => router.push("/chats")}
          aria-label="Back to chats"
          className="text-gray-600 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200"
        >
          <ArrowLeft size={21} />
        </button>
        <h1 className="flex-1 text-base font-semibold">Calls</h1>
        <button
          type="button"
          onClick={() => setNewCall(true)}
          className="flex items-center gap-1.5 rounded-full bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-tomatom"
        >
          <Plus size={16} aria-hidden />
          New call
        </button>
        <NewCallDialog open={newCall} onOpenChange={setNewCall} />
      </header>
      <div role="group" aria-label="Filter calls" className="flex gap-2 px-3 py-3">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            aria-pressed={filter === tab.id}
            onClick={() => {
              setFilter(tab.id);
              setFailed(false);
            }}
            className={cn(
              "rounded-full px-4 py-1.5 text-sm",
              filter === tab.id ? "bg-brand text-white" : "bg-gray-100 dark:bg-zinc-800"
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {page && page.calls.length > 0 ? (
          <>
            <ul>
              {page.calls.map((item) => (
                <CallRow key={item.id} item={item} />
              ))}
            </ul>
            {page.nextCursor && (
              <button
                type="button"
                onClick={() => void loadMore()}
                disabled={loadingMore}
                className="mx-auto my-3 flex items-center gap-2 rounded-full bg-gray-100 px-4 py-2 text-sm disabled:opacity-60 dark:bg-zinc-800"
              >
                {loadingMore && <Loader2 size={16} className="animate-spin" />}
                Show more
              </button>
            )}
          </>
        ) : page ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            <Phone className="size-10 text-gray-400" aria-hidden />
            <p className="font-medium">{filter === "missed" ? "No missed calls" : "No calls yet"}</p>
            {filter === "all" && (
              <p className="text-sm text-gray-500">Tap New call to ring one person or several.</p>
            )}
          </div>
        ) : failed ? (
          <div role="alert" className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <p className="text-sm text-gray-500">Could not load your calls.</p>
            <button
              type="button"
              onClick={() => {
                setFailed(false);
                setAttempt((n) => n + 1);
              }}
              className="rounded-full bg-brand px-4 py-2 text-sm text-white"
            >
              Try again
            </button>
          </div>
        ) : (
          <div role="status" aria-label="Loading calls">
            {[0, 1, 2, 3, 4].map((n) => (
              <div key={n} className="flex animate-pulse items-center gap-3 p-2">
                <span className="size-12 rounded-full bg-gray-200 dark:bg-zinc-800" />
                <span className="flex-1 space-y-2">
                  <span className="block h-3.5 w-32 rounded bg-gray-200 dark:bg-zinc-800" />
                  <span className="block h-3 w-24 rounded bg-gray-200 dark:bg-zinc-800" />
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
