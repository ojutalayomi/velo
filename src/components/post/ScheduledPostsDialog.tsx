"use client";

import { CalendarClock, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { SchedulePostDialog } from "@/components/post/SchedulePostDialog";
import { Button } from "@/components/ui/button";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { toast } from "@/lib/toast";
import { formatScheduled } from "@/lib/scheduleInput";
import type { PostSchema } from "@/lib/types/type";

type Scheduled = Pick<PostSchema, "PostID" | "Caption" | "scheduledFor" | "Image">;

async function request(method: "GET" | "PATCH" | "DELETE", body?: unknown, id?: string): Promise<Response> {
  return fetch(`/api/posts/scheduled${id ? `?id=${encodeURIComponent(id)}` : ""}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
}

/** The author's posts waiting for their time: change the time or cancel. A full-screen sheet on phones. */
export function ScheduledPostsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [items, setItems] = useState<Scheduled[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<Scheduled | null>(null);

  const load = useCallback(() => {
    request("GET")
      .then(async (response) => {
        if (!response.ok) throw new Error("failed");
        setItems((await response.json()).data ?? []);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const cancel = async (id: string) => {
    const response = await request("DELETE", undefined, id).catch(() => null);
    if (!response?.ok) return toast.error("Couldn't cancel that post. Try again.");
    setItems((current) => current?.filter((item) => item.PostID !== id) ?? null);
  };

  const reschedule = async (iso: string | null) => {
    if (!editing || !iso) return;
    const response = await request("PATCH", { id: editing.PostID, scheduledFor: iso }).catch(() => null);
    if (!response?.ok) return (await response?.json().catch(() => null))?.message ?? "Couldn't change the time. Try again.";
    load();
  };

  return (
    <>
      <ResponsiveDialog open={open} onOpenChange={onOpenChange} mobile="fullscreen">
        <ResponsiveDialogContent className="max-w-md bg-white dark:bg-zinc-900">
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Scheduled posts</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>
              Only you see these until they go live.
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          {failed ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Couldn&apos;t load your scheduled posts.</p>
          ) : items === null ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p>
          ) : items.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Nothing scheduled.</p>
          ) : (
            <ul className="max-h-[70vh] space-y-2 overflow-y-auto px-4 sm:px-0">
              {items.map((item) => (
                <li key={item.PostID} className="flex items-center gap-2 rounded-lg border p-2 dark:border-zinc-700">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{item.Caption || (item.Image?.length ? "Photo or video" : "Post")}</p>
                    <p className="text-xs text-muted-foreground">{item.scheduledFor ? formatScheduled(item.scheduledFor) : ""}</p>
                  </div>
                  <Button size="icon" variant="ghost" aria-label="Change time" onClick={() => setEditing(item)}>
                    <CalendarClock className="size-4" />
                  </Button>
                  <Button size="icon" variant="ghost" aria-label="Cancel scheduled post" onClick={() => void cancel(item.PostID)}>
                    <Trash2 className="size-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </ResponsiveDialogContent>
      </ResponsiveDialog>
      <SchedulePostDialog
        open={!!editing}
        onOpenChange={(next) => !next && setEditing(null)}
        value={editing?.scheduledFor ?? null}
        onSave={reschedule}
        title="Change time"
        saveLabel="Save"
        allowClear={false}
      />
    </>
  );
}

/** Button that opens the scheduled list. */
export function ScheduledTrigger({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-1 rounded-full px-3 py-1 text-sm text-brand hover:bg-brand/10"
    >
      <CalendarClock size={14} /> Scheduled
    </button>
  );
}
