"use client";

import { Button } from "@/components/ui/button";
import { OPEN_PERMISSIONS_EVENT } from "@/lib/permissions";
import { ArrowLeft } from "lucide-react";

import NotificationPreferencesCard from "@/components/NotificationPreferencesCard";
import PushNotificationSettings from "@/components/PushNotificationSettings";
import { useNavigateWithHistory } from "@/hooks/useNavigateWithHistory";

export default function NotificationSettingsPage() {
  const navigate = useNavigateWithHistory();

  return (
    <div className="h-screen max-h-screen w-full overflow-auto bg-white text-foreground dark:bg-zinc-950">
      <header className="sticky top-0 z-10 border-b border-border/70 bg-white/90 backdrop-blur-md dark:bg-zinc-950/90">
        <div className="flex items-center gap-2 px-2 py-2">
          <button
            type="button"
            aria-label="Go back"
            className="grid size-10 shrink-0 place-items-center rounded-full outline-hidden hover:bg-black/5 focus-visible:ring-2 focus-visible:ring-brand/60 dark:hover:bg-white/10"
            // Opened straight from a link there is no history to go back to: land on the inbox.
            onClick={() => navigate("/notifications")}
          >
            <ArrowLeft className="size-5" />
          </button>
          <h1 className="text-lg font-semibold tracking-tight">Notification settings</h1>
        </div>
      </header>

      <main className="divide-y divide-border/70 px-4 pb-28">
        <p className="py-4 text-sm text-muted-foreground">
          Choose how OyaGist alerts you. Your notifications list keeps a history of activity either way.
        </p>
        <PushNotificationSettings />
        <div className="flex items-center justify-between gap-3 py-4">
          <p className="text-sm text-muted-foreground">
            Notifications, microphone and camera, and location.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => window.dispatchEvent(new Event(OPEN_PERMISSIONS_EVENT))}
          >
            Review permissions
          </Button>
        </div>
        <NotificationPreferencesCard />
      </main>
    </div>
  );
}
