"use client";

import { useCallback, useEffect, useRef } from "react";

import { fetchFreshLinks, staleMessageIds } from "@/lib/chatFileLinks";
import { isChatFileHost } from "@/lib/signedLinks";
import type { MessageAttributes } from "@/lib/types/type";
import { applyFreshLinks } from "@/redux/chatSlice";
import { useAppDispatch } from "@/redux/hooks";

const RETRY_AFTER_MS = 5 * 60 * 1000;
const RECHECK_EVERY_MS = 10 * 60 * 1000;
const MAX_PER_RUN = 200;

/**
 * Chat files are private, so their links expire, and the offline cache keeps messages for much
 * longer than a link lives. This asks the server for new links, for the messages in view's chat
 * whose links are missing a signature or close to expiring, and puts them into the store (which
 * the cache then saves). A failed attempt is not repeated for a few minutes.
 */
export function useFreshAttachmentLinks(messages: MessageAttributes[]) {
  const dispatch = useAppDispatch();
  const latest = useRef(messages);
  const busy = useRef(new Set<string>());
  const lastTry = useRef(new Map<string, number>());
  const failedTry = useRef(new Map<string, number>());

  useEffect(() => {
    latest.current = messages;
  });

  const run = useCallback(async () => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    const now = Date.now();
    const ids = staleMessageIds(
      latest.current,
      now,
      (id) => busy.current.has(id) || now - (lastTry.current.get(id) ?? 0) < RETRY_AFTER_MS
    ).slice(0, MAX_PER_RUN);
    if (ids.length === 0) return;
    for (const id of ids) {
      busy.current.add(id);
      lastTry.current.set(id, now);
    }
    try {
      const links = await fetchFreshLinks(ids);
      if (Object.keys(links).length > 0) dispatch(applyFreshLinks(links));
    } catch {
      // Offline or the server is down: the cooldown above retries later.
    } finally {
      for (const id of ids) busy.current.delete(id);
    }
  }, [dispatch]);

  // A link can fail before it expires (the key that signed it was revoked, the file moved). When a
  // chat file fails to load, ask for a new link for its message, whatever the link's own dates say.
  const refreshFailed = useCallback(
    async (id: string) => {
      const now = Date.now();
      if (busy.current.has(id) || now - (failedTry.current.get(id) ?? 0) < RETRY_AFTER_MS) return;
      failedTry.current.set(id, now);
      busy.current.add(id);
      try {
        const links = await fetchFreshLinks([id]);
        if (Object.keys(links).length > 0) dispatch(applyFreshLinks(links));
      } catch {
        // Offline: the person can retry later; the cooldown stops a loop.
      } finally {
        busy.current.delete(id);
      }
    },
    [dispatch]
  );

  useEffect(() => {
    const onError = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLImageElement || target instanceof HTMLMediaElement)) return;
      const src = target.currentSrc || target.src;
      if (!src || !isChatFileHost(src)) return;
      const message = latest.current.find((m) => !m.viewOnce && m.attachments?.some((a) => a?.url === src));
      if (message?._id) void refreshFailed(String(message._id));
    };
    // Resource errors do not bubble, so listen in the capture phase.
    document.addEventListener("error", onError, true);
    return () => document.removeEventListener("error", onError, true);
  }, [refreshFailed]);

  useEffect(() => {
    void run();
  }, [messages, run]);

  useEffect(() => {
    const timer = setInterval(() => void run(), RECHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [run]);
}
