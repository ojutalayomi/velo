"use client";
import { Loader2, Mail } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { EMAIL_CHANGES_OFF_MESSAGE } from "@/lib/emailChangeRules";
import { toast } from "@/lib/toast";

type Status = {
  allowed: boolean;
  blocker: string | null;
  twoFactor: boolean;
  pending: { newEmail: string; held: boolean; expiresAt?: number; applyAt?: number } | null;
};

/**
 * The Email field of Personal information: shows the address, and a way to change it. Changing
 * needs the password (and a current code when two-factor is on) and then a link sent to the new address.
 */
export function EmailChangeSetting({ email }: { email: string }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [open, setOpen] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/account/email");
      const json = await res.json().catch(() => null);
      if (res.ok && json?.data) setStatus(json.data as Status);
    } catch {
      /* the field still shows the address; the button just stays hidden */
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/account/email")
      .then((res) => res.json().catch(() => null).then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }) => {
        if (!cancelled && ok && json?.data) setStatus(json.data as Status);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    // This form sits inside the profile form (its dialog is a portal, but React events still bubble).
    e.stopPropagation();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/account/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newEmail, password, ...(status?.twoFactor ? { code } : {}) }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) return setError(json?.message || "Something went wrong. Please try again.");
      setOpen(false);
      setPassword("");
      setCode("");
      await load();
      toast.success("Check your new inbox for a confirmation link");
    } catch {
      setError("Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/account/email", { method: "DELETE" });
      if (!res.ok) return toast.error("Could not cancel the change");
      await load();
      toast.success("The change was cancelled");
    } finally {
      setBusy(false);
    }
  };

  const note = !status
    ? null
    : !status.allowed
      ? EMAIL_CHANGES_OFF_MESSAGE
      : status.blocker;

  return (
    <div className="space-y-1.5">
      <Label htmlFor="email">Email</Label>
      <div className="flex gap-2">
        <Input id="email" value={email} readOnly disabled />
        {status && status.allowed && !status.blocker && (
          <Button type="button" variant="outline" onClick={() => setOpen(true)}>
            Change
          </Button>
        )}
      </div>
      {note && <p className="text-xs text-gray-500 dark:text-gray-400">{note}</p>}
      {status?.pending && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-xl bg-amber-50 p-3 text-xs ring-1 ring-amber-200 dark:bg-amber-950/40 dark:ring-amber-900">
          {status.pending.held ? (
            <span>
              Your email will change to <strong>{status.pending.newEmail}</strong> on{" "}
              {new Date(status.pending.applyAt ?? 0).toLocaleString()}. Until then, keep signing in with {email}.
            </span>
          ) : (
            <span>
              We sent a link to <strong>{status.pending.newEmail}</strong>. Your email stays the same until you open it, and then for 24 hours.
            </span>
          )}
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={withdraw}>
            Cancel
          </Button>
        </div>
      )}

      <ResponsiveDialog open={open} onOpenChange={setOpen}>
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Change your email</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>
              We send a link to the new address, and a notice to {email}. Nothing changes until the new address confirms, and then not for 24 hours. When it does, every device is signed out and signs in with the new address.
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          <form onSubmit={submit} className="space-y-3 px-4 pb-4">
            <div className="space-y-1.5">
              <Label htmlFor="new-email">New email</Label>
              <Input id="new-email" type="email" autoComplete="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} disabled={busy} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="email-change-password">Current password</Label>
              <Input id="email-change-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} required />
            </div>
            {status?.twoFactor && (
              <div className="space-y-1.5">
                <Label htmlFor="email-change-code">Authentication code</Label>
                <Input id="email-change-code" inputMode="text" autoComplete="one-time-code" placeholder="6-digit or recovery code" value={code} onChange={(e) => setCode(e.target.value)} disabled={busy} required />
              </div>
            )}
            {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
            <Button type="submit" className="h-10 w-full" disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <><Mail className="size-4" /> Send confirmation link</>}
            </Button>
          </form>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </div>
  );
}
