"use client";

import { Bell, Camera, Check, MapPin } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { useUser } from "@/app/providers/UserProvider";
import { Button } from "@/components/ui/button";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import {
  OPEN_PERMISSIONS_EVENT,
  PERMISSION_KINDS,
  PermissionKind,
  PermissionStates,
  permissionsAskedKey,
  readPermissionStates,
  requestLocation,
  requestMedia,
  shouldAskPermissions,
} from "@/lib/permissions";

const ROWS: Record<PermissionKind, { icon: typeof Bell; title: string; why: string }> = {
  notifications: {
    icon: Bell,
    title: "Notifications",
    why: "Get messages, calls and replies when the app is closed.",
  },
  media: {
    icon: Camera,
    title: "Microphone and camera",
    why: "Take photos, send voice notes, and make voice and video calls.",
  },
  location: {
    icon: MapPin,
    title: "Location",
    why: "Share where you are in a post or chat. Only when you choose to.",
  },
};

const SHOW_DELAY_MS = 3000;

function rememberAsked(userId: string) {
  try {
    localStorage.setItem(permissionsAskedKey(userId), "1");
  } catch {
    /* asked again next time */
  }
}

function wasAsked(userId: string): boolean {
  try {
    return localStorage.getItem(permissionsAskedKey(userId)) === "1";
  } catch {
    return false;
  }
}

/**
 * Asks for notifications, microphone and camera, and location in one place, once after the person
 * signs in, instead of browser prompts popping up at random moments. Phones get a sheet. "Not now"
 * is remembered; `OPEN_PERMISSIONS_EVENT` brings it back.
 */
export function PermissionsSheet() {
  const { userdata } = useUser();
  const userId = userdata?._id ?? "";
  const push = usePushNotifications();
  const [open, setOpen] = useState(false);
  const [states, setStates] = useState<PermissionStates | null>(null);
  const [busy, setBusy] = useState<PermissionKind | null>(null);

  const refresh = useCallback(async () => setStates(await readPermissionStates()), []);

  // After sign-in, once things have settled, ask if there is anything left to allow.
  useEffect(() => {
    if (!userId || wasAsked(userId)) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const current = await readPermissionStates();
      if (cancelled) return;
      setStates(current);
      if (shouldAskPermissions(current, false)) setOpen(true);
      else rememberAsked(userId);
    }, SHOW_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [userId]);

  useEffect(() => {
    const reopen = () => {
      void refresh();
      setOpen(true);
    };
    window.addEventListener(OPEN_PERMISSIONS_EVENT, reopen);
    return () => window.removeEventListener(OPEN_PERMISSIONS_EVENT, reopen);
  }, [refresh]);

  const close = (next: boolean) => {
    setOpen(next);
    if (!next && userId) rememberAsked(userId);
  };

  const allow = async (kind: PermissionKind) => {
    setBusy(kind);
    try {
      if (kind === "notifications") await push.subscribe();
      else if (kind === "media") await requestMedia();
      else await requestLocation();
    } finally {
      await refresh();
      setBusy(null);
    }
  };

  const allowAll = async () => {
    for (const kind of PERMISSION_KINDS) {
      if (states?.[kind] === "prompt") await allow(kind);
    }
  };

  if (!states) return null;
  const visible = PERMISSION_KINDS.filter((kind) => states[kind] !== "unsupported");
  const pending = visible.some((kind) => states[kind] === "prompt");

  return (
    <ResponsiveDialog open={open} onOpenChange={close}>
      <ResponsiveDialogContent>
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Allow a few things</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            OyaGist works best with these. Your browser will ask for each one, and you can change them any time.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <ul className="flex flex-col gap-3">
          {visible.map((kind) => {
            const { icon: Icon, title, why } = ROWS[kind];
            const state = states[kind];
            return (
              <li key={kind} className="flex items-center gap-3 rounded-xl border p-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand">
                  <Icon className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{title}</span>
                  <span className="block text-xs text-gray-500 dark:text-gray-400">
                    {state === "denied" ? "Blocked. Turn it on in your browser's site settings." : why}
                  </span>
                </span>
                {state === "granted" ? (
                  <span className="flex items-center gap-1 text-xs font-medium text-green-600" aria-label={`${title} allowed`}>
                    <Check className="size-4" /> Allowed
                  </span>
                ) : state === "prompt" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy !== null}
                    onClick={() => void allow(kind)}
                    aria-label={`Allow ${title}`}
                  >
                    {busy === kind ? "Waiting" : "Allow"}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
        <div className="mt-2 flex flex-col gap-2">
          {pending && (
            <Button onClick={() => void allowAll()} disabled={busy !== null}>
              Allow all
            </Button>
          )}
          <Button variant="ghost" onClick={() => close(false)}>
            {pending ? "Not now" : "Done"}
          </Button>
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
