"use client";

import { ArrowLeft, Link2Off, Loader2, Phone, Video } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { useSocket } from "@/app/providers/SocketProvider";
import { useCall, type CallLinkInfo } from "@/components/call/callContext";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

/** The states the socket server answers with (velo-socket/src/lib/callPeople.ts), plus no answer at all. */
type LinkState = "open" | "asking" | "let-in" | "in-call" | "full" | "refused" | "busy" | "ended" | "unreachable";
type Answer = { state: LinkState; count?: number } & Partial<CallLinkInfo>;

const ANSWER_TIMEOUT_MS = 8000;

const EXPLAIN: Record<LinkState, (host: string) => string> = {
  open: (host) => `${host} will be asked to let you in. You'll join as soon as they do.`,
  asking: (host) => `Waiting for ${host} to let you in…`,
  "let-in": () => "You can join this call.",
  "in-call": () => "You're already in this call.",
  full: () => "This call is full. Try again when someone leaves.",
  refused: (host) => `${host} didn't let you in.`,
  busy: () => "You're on another call. Leave it to join this one.",
  ended: () => "This link stops working when the call ends. Ask for a new one.",
  unreachable: () => "Could not reach the call. Check your connection and try again.",
};

/** Opened from a call link: see whose call it is, ask to come in, and join once let in. */
export default function JoinCall({ token }: { token: string }) {
  const router = useRouter();
  const socket = useSocket();
  const { state: call, joinFromLink } = useCall();
  const [answer, setAnswer] = useState<Answer | null>(null);
  const asking = useRef(false);
  const inCall = call.status !== "idle";

  const send = useCallback(
    (event: "call:link-open" | "call:link-ask") => {
      socket?.timeout(ANSWER_TIMEOUT_MS).emit(event, { token }, (error: Error | null, reply?: Answer) => {
        const next: Answer = error || !reply ? { state: "unreachable" } : reply;
        asking.current = next.state === "asking";
        setAnswer(next);
        if (event === "call:link-ask" && next.state === "let-in") void joinFromLink(next as CallLinkInfo);
      });
    },
    [socket, token, joinFromLink]
  );

  // Look the link up on opening the page, and again after a call or a lost connection.
  useEffect(() => {
    if (!socket || inCall) return;
    const look = () => send(asking.current ? "call:link-ask" : "call:link-open");
    if (socket.connected) look();
    socket.on("connect", look);
    return () => void socket.off("connect", look);
  }, [socket, inCall, send]);

  useEffect(() => {
    if (!socket) return;
    const onAnswer = (data: { callId: string; state: LinkState }) => {
      if (!asking.current) return;
      asking.current = false;
      // Let in: ask once more, which answers with what is needed to join.
      if (data.state === "let-in") send("call:link-ask");
      else setAnswer((prev) => ({ ...prev, state: data.state }));
    };
    socket.on("call:link-answer", onAnswer);
    return () => {
      socket.off("call:link-answer", onAnswer);
      if (asking.current) socket.emit("call:link-cancel");
      asking.current = false;
    };
  }, [socket, send]);

  const cancel = () => {
    socket?.emit("call:link-cancel");
    asking.current = false;
    setAnswer((prev) => prev && { ...prev, state: "open" });
  };

  const state = answer?.state;
  const host = answer?.host?.name ?? "the host";
  const isVideo = answer?.callType === "video";
  const Kind = isVideo ? Video : Phone;
  const canAsk = state === "open" || state === "let-in";
  const canRetry = state === "unreachable" || state === "full" || state === "busy";
  const button =
    "mt-6 flex w-full items-center justify-center gap-2 rounded-full bg-brand px-4 py-3 text-sm font-medium text-white hover:bg-tomatom disabled:opacity-50";

  return (
    <div className="chat-screen-height z-10 flex size-full flex-1 flex-col overflow-hidden rounded-lg border-l bg-white shadow-md mobile:absolute tablets1:z-[unset] tablets1:w-auto dark:bg-zinc-950 dark:text-slate-200">
      <header className="flex min-h-12 items-center gap-4 border-b px-3 py-2">
        <button
          type="button"
          onClick={() => router.push("/chats/calls")}
          aria-label="Back to calls"
          className="text-gray-600 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200"
        >
          <ArrowLeft size={21} />
        </button>
        <h1 className="text-base font-semibold">Join a call</h1>
      </header>
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto p-6 text-center">
        {!answer ? (
          <Loader2 className="size-6 animate-spin text-gray-400" role="status" aria-label="Loading the call" />
        ) : (
          <div className="w-full max-w-xs">
            {answer.host ? (
              <>
                <Avatar className="mx-auto size-24">
                  <AvatarImage src={answer.host.avatar} alt="" className="object-cover" />
                  <AvatarFallback className="text-2xl">{answer.host.name.slice(0, 2).toUpperCase()}</AvatarFallback>
                </Avatar>
                <h2 className="mt-4 text-xl font-semibold">{answer.host.name}&apos;s call</h2>
                <p className="mt-1 flex items-center justify-center gap-1.5 text-sm text-gray-500 dark:text-gray-400">
                  <Kind size={14} aria-hidden />
                  {isVideo ? "Video call" : "Voice call"}
                  {!!answer.count && ` · ${answer.count} in it now`}
                </p>
              </>
            ) : (
              <>
                <Link2Off className="mx-auto size-10 text-gray-400" aria-hidden />
                <h2 className="mt-3 text-lg font-semibold">
                  {state === "ended" ? "This call has ended" : "Can't open this call"}
                </h2>
              </>
            )}
            <p className="mt-4 text-sm text-gray-600 dark:text-gray-300" aria-live="polite">
              {EXPLAIN[state ?? "ended"](host)}
            </p>
            {canAsk && (
              <button type="button" onClick={() => send("call:link-ask")} disabled={inCall} className={button}>
                <Kind size={18} aria-hidden />
                {state === "let-in" ? "Join call" : "Ask to join"}
              </button>
            )}
            {state === "asking" && (
              <>
                <Loader2 className="mx-auto mt-6 size-6 animate-spin text-brand" aria-hidden />
                <button type="button" onClick={cancel} className="mt-4 rounded-full px-4 py-2 text-sm font-medium hover:bg-gray-100 dark:hover:bg-zinc-900">
                  Cancel
                </button>
              </>
            )}
            {canRetry && (
              <button type="button" onClick={() => send("call:link-open")} className={button}>
                Try again
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
