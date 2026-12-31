"use client";
import { Loader2, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsUI";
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
import { DELETION_HOLD_DAYS } from "@/lib/accountDeletionRules";
import { toast } from "@/lib/toast";

type Status = {
  deleteAt: string | null;
  twoFactor: boolean;
  proof: "password" | "code";
  blocker: string | null;
};

const call = async (path: string, method: "GET" | "POST" | "DELETE", body?: unknown) => {
  const res = await fetch(path, {
    method,
    ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  }).catch(() => null);
  const json = await res?.json().catch(() => null);
  if (!res?.ok) throw new Error(json?.message || "Something went wrong. Check your connection and try again.");
  return json.data;
};

/** Delete account, at the end of Privacy and security: ask for it, or keep the account while it waits. */
export function DeleteAccountSetting() {
  const [status, setStatus] = useState<Status | null>(null);
  const [open, setOpen] = useState(false);
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    call("/api/account/delete", "GET")
      .then((data: Status) => active && setStatus(data))
      .catch(() => {}); // the row stays hidden
    return () => {
      active = false;
    };
  }, []);

  if (!status) return null;
  const byPassword = status.proof === "password";

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await job();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const { deleteAt } = await call("/api/account/delete", "POST", {
        [byPassword ? "password" : "emailCode"]: secret,
        ...(status.twoFactor ? { code } : {}),
      });
      setStatus({ ...status, deleteAt });
      setOpen(false);
      setSecret("");
      setCode("");
      setCodeSent(false);
    });
  };

  const sendCode = () =>
    run(async () => {
      await call("/api/account/delete/code", "POST");
      setCodeSent(true);
    });

  const keep = () =>
    run(async () => {
      await call("/api/account/delete", "DELETE");
      setStatus({ ...status, deleteAt: null });
      toast.success("Your account will not be deleted");
    });

  return (
    <SettingsGroup title="Delete account">
      {status.deleteAt ? (
        <div role="status" className="space-y-3 px-4 py-3.5 text-sm">
          <p>
            Your account will be deleted on <strong>{new Date(status.deleteAt).toLocaleString()}</strong>. Until then you can use it as usual, or keep it.
          </p>
          {error && <p className="text-destructive" role="alert">{error}</p>}
          <Button type="button" variant="outline" disabled={busy} onClick={keep}>
            Keep my account
          </Button>
        </div>
      ) : status.blocker ? (
        <SettingsRow icon={<Trash2 size={20} />} label="Delete account" description={status.blocker} />
      ) : (
        <SettingsRow
          icon={<Trash2 size={20} />}
          label="Delete account"
          description={`Your account is deleted ${DELETION_HOLD_DAYS} days after you ask`}
          destructive
          onClick={() => setOpen(true)}
        />
      )}

      <ResponsiveDialog open={open} onOpenChange={setOpen}>
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Delete your account?</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>
              In {DELETION_HOLD_DAYS} days your profile, posts, comments, statuses and followers are deleted for good. You can keep your account any time before then.
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          <form onSubmit={submit} className="space-y-3 px-4 pb-4">
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Messages you sent stay in other people&apos;s chats, shown as from a deleted user. Automatic renewal of a paid verification is turned off now, and payments are not returned.
            </p>
            {byPassword || codeSent ? (
              <div className="space-y-1.5">
                <Label htmlFor="delete-secret">{byPassword ? "Current password" : "Code we emailed you"}</Label>
                <Input
                  id="delete-secret"
                  type={byPassword ? "password" : "text"}
                  inputMode={byPassword ? undefined : "numeric"}
                  autoComplete={byPassword ? "current-password" : "one-time-code"}
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  disabled={busy}
                  required
                />
              </div>
            ) : (
              <Button type="button" variant="outline" className="h-10 w-full" disabled={busy} onClick={sendCode}>
                Email me a code
              </Button>
            )}
            {status.twoFactor && (
              <div className="space-y-1.5">
                <Label htmlFor="delete-code">Authentication code</Label>
                <Input id="delete-code" autoComplete="one-time-code" placeholder="6-digit or recovery code" value={code} onChange={(e) => setCode(e.target.value)} disabled={busy} required />
              </div>
            )}
            {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
            <Button type="submit" variant="destructive" className="h-10 w-full" disabled={busy || !secret}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : "Delete my account"}
            </Button>
          </form>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </SettingsGroup>
  );
}
