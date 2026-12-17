"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { useStore } from "react-redux";

import { jumpToMessage } from "@/lib/chatJump";
import type { MessageAttributes } from "@/lib/types/type";
import { appendMessages } from "@/redux/chatSlice";
import { useAppDispatch } from "@/redux/hooks";
import type { RootState } from "@/redux/store";

/** Long enough for a locked chat to be opened with a passkey before giving up. */
const GIVE_UP_MS = 20_000;
const RETRY_MS = 200;

/**
 * Opens a chat at a message when the address has `?message=<id>` (a tap on a search result).
 * If the message is not in the browser yet (the chat list only carries the newest ones) the
 * messages around it are fetched and merged first. The list may take a moment to mount, so the
 * jump is retried; the parameter is removed once it has worked or it is clear it won't.
 */
export function useOpenAtMessage(chatId: string | undefined) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const target = searchParams?.get("message") ?? "";

  useEffect(() => {
    if (!target || !chatId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let fetching = false;
    let fetched = false;
    const started = Date.now();

    const finish = () => {
      if (cancelled) return;
      const next = new URLSearchParams(window.location.search);
      next.delete("message");
      const query = next.toString();
      router.replace(query ? `${pathname}?${query}` : (pathname ?? "/chats"), { scroll: false });
    };

    const loadAround = async () => {
      fetching = true;
      try {
        const res = await fetch(
          `/api/chats/messages?chatId=${encodeURIComponent(chatId)}&around=${encodeURIComponent(target)}`
        );
        if (res.ok) {
          const data = (await res.json()) as { messages?: MessageAttributes[] };
          if (!cancelled && data.messages?.length) dispatch(appendMessages(data.messages));
        } else if (res.status === 404 || res.status === 403) {
          // Gone (deleted) or not ours: nothing to open at.
          finish();
        }
      } catch {
        // Offline or a hiccup: the retry loop keeps trying the jump with what is loaded.
      } finally {
        fetching = false;
        fetched = true;
      }
    };

    const tick = () => {
      if (cancelled) return;
      const loaded = store.getState().chat.messages.some((m) => String(m._id) === target);
      if (!loaded && !fetched && !fetching) {
        void loadAround().then(() => {
          if (!cancelled) timer = setTimeout(tick, 0);
        });
        return;
      }
      if (loaded && jumpToMessage(target)) {
        finish();
        return;
      }
      if (Date.now() - started > GIVE_UP_MS) {
        finish();
        return;
      }
      timer = setTimeout(tick, RETRY_MS);
    };
    tick();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [target, chatId, dispatch, store, router, pathname]);
}
