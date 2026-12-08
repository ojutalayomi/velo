"use client";

import {
  TREND_CACHE_TTL_MS,
  TREND_MAX_LIMIT,
  TREND_MIN_AUTHORS,
  TREND_TOPIC_MIN_AUTHORS,
  TREND_WINDOW_HOURS,
  trendKind,
  type TrendsResponse,
} from "./trends";

export type TrendsState = {
  snapshot: TrendsResponse | null;
  loading: boolean;
  error: boolean;
};

const SAVED_KEY = "velo-trends-snapshot";

/** The last good list, kept so the panel still has something to show offline. Not user specific. */
function saveSnapshot(snapshot: TrendsResponse) {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(snapshot));
  } catch {
    // storage unavailable or full
  }
}

function readSavedSnapshot(): TrendsResponse | null {
  try {
    const raw = localStorage.getItem(SAVED_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return isSnapshot(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

const initialState: TrendsState = { snapshot: null, loading: true, error: false };
let state = initialState;
let expiresAt = 0;
let inFlight: Promise<void> | null = null;
const listeners = new Set<() => void>();

export const getTrendsState = () => state;
export const getServerTrendsState = () => initialState;
export function subscribeTrends(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function publish(next: TrendsState) {
  state = next;
  listeners.forEach((listener) => listener());
}

const HASHTAG_TAG = /^[a-z0-9_]+$/;
/** One or two words of letters, marks, digits and apostrophes, as people wrote them. */
const TOPIC_TAG = /^[\p{L}\p{M}\p{N}'’]+(?: [\p{L}\p{M}\p{N}'’]+)?$/u;

function isTrend(trend: unknown): boolean {
  if (!trend || typeof trend !== "object") return false;
  const { tag, kind, postCount, authorCount } = trend as Record<string, unknown>;
  // A list saved before topics existed has no kind: those are hashtags.
  if (kind !== undefined && kind !== "hashtag" && kind !== "topic") return false;
  const isTopic = trendKind({ kind }) === "topic";
  return (
    typeof tag === "string" &&
    tag.length <= 60 &&
    (isTopic ? TOPIC_TAG : HASHTAG_TAG).test(tag) &&
    Number.isSafeInteger(postCount) &&
    Number.isSafeInteger(authorCount) &&
    (authorCount as number) >= (isTopic ? TREND_TOPIC_MIN_AUTHORS : TREND_MIN_AUTHORS) &&
    (postCount as number) >= (authorCount as number)
  );
}

function isSnapshot(value: unknown): value is TrendsResponse {
  if (!value || typeof value !== "object") return false;
  const data = value as TrendsResponse;
  return (
    data.windowHours === TREND_WINDOW_HOURS &&
    typeof data.generatedAt === "string" &&
    Number.isFinite(Date.parse(data.generatedAt)) &&
    Array.isArray(data.data) &&
    data.data.length <= TREND_MAX_LIMIT &&
    data.data.every(isTrend)
  );
}

/** Share the full list across sidebar/page mounts and coalesce concurrent refreshes. */
export function refreshTrends(force = false): Promise<void> {
  if (inFlight) return inFlight;
  if (!force && state.snapshot && Date.now() < expiresAt) return Promise.resolve();
  publish({ ...state, loading: true, error: false });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  inFlight = (async () => {
    try {
      const response = await fetch(`/api/trends?limit=${TREND_MAX_LIMIT}`, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Unable to load trends");
      const snapshot: unknown = await response.json();
      if (!isSnapshot(snapshot)) throw new Error("Invalid trends response");
      // Do not extend a server snapshot's lifetime by another client cache window.
      expiresAt = Math.min(Date.now(), Date.parse(snapshot.generatedAt)) + TREND_CACHE_TTL_MS;
      saveSnapshot(snapshot);
      publish({ snapshot, loading: false, error: false });
    } catch {
      publish({ snapshot: state.snapshot ?? readSavedSnapshot(), loading: false, error: true });
    } finally {
      clearTimeout(timeout);
      inFlight = null;
    }
  })();
  return inFlight;
}
