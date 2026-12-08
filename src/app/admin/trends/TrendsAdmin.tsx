"use client";
import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/lib/toast";
import { trendLabel, type TrendKind } from "@/lib/trends";

interface AdminTrend {
  tag: string;
  kind: TrendKind;
  postCount: number;
  authorCount: number;
  key: string;
  /** The hidden entry that hides this trend: its own key, or a word inside it. */
  hiddenKey: string | null;
}

interface HiddenRow {
  key: string;
  term: string;
  reason?: string;
  hiddenBy: string;
  hiddenAt: string;
}

interface Inference {
  enabled: boolean;
  baselineDays: number;
  baselinePosts: number;
  minDays: number;
  minPosts: number;
}

interface View {
  trending: AdminTrend[];
  hidden: HiddenRow[];
  inference: Inference;
}

async function call(method: string, body?: unknown) {
  const res = await fetch("/api/admin/trends", {
    method,
    ...(body !== undefined && {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.message || "Something went wrong");
  return json;
}

export default function TrendsAdmin() {
  const [view, setView] = useState<View | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [term, setTerm] = useState("");
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    try {
      setView((await call("GET")).data);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load trends");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const hide = async (value: string, why?: string) => {
    setBusy(true);
    try {
      const json = await call("POST", { term: value, ...(why && { reason: why }) });
      toast.success(
        json.data.already
          ? "Already hidden"
          : "Hidden. It leaves Trending for everyone within a few minutes."
      );
      setTerm("");
      setReason("");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not hide that");
    } finally {
      setBusy(false);
    }
  };

  const show = async (key: string) => {
    setBusy(true);
    try {
      await call("DELETE", { key });
      toast.success("Shown again. It can return to Trending within a few minutes.");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not show that again");
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void hide(term, reason.trim() || undefined);
  };

  if (loading) return <Loader2 className="mx-auto my-8 size-6 animate-spin" />;
  if (!view) return <p className="py-8 text-center text-gray-500">Could not load trends.</p>;

  const { inference } = view;
  const termOf = (key: string) => view.hidden.find((row) => row.key === key)?.term ?? key;

  return (
    <div className="space-y-6">
      {!inference.enabled && (
        <p
          role="note"
          className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
        >
          Topics written in plain text are off for now. To tell what is new from what people always
          say, they need at least {inference.minDays} days and {inference.minPosts} public posts of
          history before today; there are {inference.baselineDays} days and {inference.baselinePosts}{" "}
          posts. Hashtags still trend.
        </p>
      )}

      <form onSubmit={submit} className="space-y-3 rounded-md border p-4">
        <label htmlFor="hide-term" className="block text-sm font-medium">
          Hide a word, phrase or hashtag
        </label>
        <Input
          id="hide-term"
          placeholder="e.g. fuel price, or #fuelprice"
          maxLength={60}
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          required
        />
        <label htmlFor="hide-reason" className="block text-sm text-gray-500">
          Reason (optional, kept in the audit log)
        </label>
        <Input
          id="hide-reason"
          maxLength={200}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <p className="text-sm text-gray-500">
          It leaves Trending for everyone within a few minutes. Hiding a word also hides phrases and
          hashtags that contain it as a separate word (like #fuel_price). Posts are not touched, and
          you can hide something before it trends.
        </p>
        <Button type="submit" disabled={busy || !term.trim()}>
          {busy ? "Saving…" : "Hide from Trending"}
        </Button>
      </form>

      <section aria-labelledby="trending-now">
        <h2 id="trending-now" className="mb-2 text-lg font-semibold">
          Trending now
        </h2>
        {view.trending.length === 0 ? (
          <p className="py-6 text-center text-gray-500">Nothing is trending right now.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {view.trending.map((trend) => (
              <li key={trend.key} className="flex flex-wrap items-center gap-3 p-3">
                <div className={`min-w-0 flex-1 ${trend.hiddenKey ? "opacity-60" : ""}`}>
                  <p className="truncate font-medium">
                    {trendLabel(trend)}
                    <span className="ml-2 text-xs font-normal text-gray-500">
                      {trend.kind === "topic" ? "topic" : "hashtag"}
                    </span>
                    {trend.hiddenKey && (
                      <span className="ml-2 text-xs font-normal text-amber-700 dark:text-amber-300">
                        hidden
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-gray-500">
                    {trend.postCount} {trend.postCount === 1 ? "post" : "posts"} ·{" "}
                    {trend.authorCount} people
                  </p>
                </div>
                <TrendAction
                  trend={trend}
                  busy={busy}
                  termOf={termOf}
                  onHide={hide}
                  onShow={show}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="hidden-terms">
        <h2 id="hidden-terms" className="mb-2 text-lg font-semibold">
          Hidden
        </h2>
        {view.hidden.length === 0 ? (
          <p className="py-6 text-center text-gray-500">Nothing is hidden.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {view.hidden.map((row) => (
              <li key={row.key} className="flex flex-wrap items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{row.term}</p>
                  <p className="text-xs text-gray-500">
                    {new Date(row.hiddenAt).toLocaleString()} · admin {row.hiddenBy.slice(-6)}
                    {row.reason && ` · ${row.reason}`}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  aria-label={`Show again ${row.term}`}
                  onClick={() => show(row.key)}
                >
                  Show again
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Hide, or undo the hiding that applies to this trend (its own, or a word inside it). */
function TrendAction({
  trend,
  busy,
  termOf,
  onHide,
  onShow,
}: {
  trend: AdminTrend;
  busy: boolean;
  termOf: (key: string) => string;
  onHide: (term: string) => void;
  onShow: (key: string) => void;
}) {
  const { hiddenKey } = trend;
  if (!hiddenKey) {
    return (
      <Button
        size="sm"
        variant="destructive"
        disabled={busy}
        aria-label={`Hide ${trendLabel(trend)}`}
        onClick={() => onHide(trend.tag)}
      >
        Hide
      </Button>
    );
  }
  // A phrase can be hidden because one of its words is: say which, so the right entry is undone.
  const byOwnEntry = hiddenKey === trend.key;
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={busy}
      aria-label={byOwnEntry ? `Show again ${trendLabel(trend)}` : undefined}
      onClick={() => onShow(hiddenKey)}
    >
      {byOwnEntry ? "Show again" : `Show “${termOf(hiddenKey)}” again`}
    </Button>
  );
}
