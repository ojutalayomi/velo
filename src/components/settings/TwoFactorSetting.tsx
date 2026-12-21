"use client";
import { Copy, Download, ShieldCheck } from "lucide-react";
import { useState } from "react";

import { SettingsRow } from "@/components/settings/SettingsUI";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { toast } from "@/lib/toast";

type Step = "intro" | "scan" | "codes" | "manage" | "confirm";
type Action = "regenerate" | "disable";

async function call<T>(url: string, init?: RequestInit): Promise<{ ok: boolean; data?: T; message?: string }> {
  try {
    const res = await fetch(url, init);
    const json = (await res.json().catch(() => null)) as { data?: T; message?: string } | null;
    return { ok: res.ok, data: json?.data, message: json?.message };
  } catch {
    return { ok: false, message: "Check your connection and try again." };
  }
}

const post = (url: string, body?: unknown) =>
  call<Record<string, unknown>>(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });

/**
 * Two-factor sign-in with an authenticator app, in the Security group: a row that opens a sheet for
 * setting it up (scan, confirm, save recovery codes) or, when it is on, managing it. Turning it off or
 * getting new recovery codes asks for a current code.
 */
export function TwoFactorSetting({ enabled, onChanged }: { enabled: boolean; onChanged: (enabled: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("intro");
  const [action, setAction] = useState<Action>("disable");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState<{ secret: string; uri: string; qr: string } | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [recoveryLeft, setRecoveryLeft] = useState<number | null>(null);

  const reset = (next: Step) => {
    setStep(next);
    setCode("");
    setError(null);
  };

  const openDialog = () => {
    setOpen(true);
    setSaved(false);
    reset(enabled ? "manage" : "intro");
    if (enabled) {
      setRecoveryLeft(null);
      call<{ recoveryLeft: number }>("/api/2fa/status").then((r) => setRecoveryLeft(r.data?.recoveryLeft ?? null));
    }
  };

  // Closing in the middle of showing recovery codes would lose them for good.
  const onOpenChange = (next: boolean) => {
    if (!next && step === "codes" && !saved && !confirm("You haven't confirmed you saved your recovery codes. Close anyway?")) return;
    setOpen(next);
  };

  const start = async () => {
    setBusy(true);
    setError(null);
    const r = await call<{ secret: string; uri: string; qr: string }>("/api/2fa/setup", { method: "POST" });
    setBusy(false);
    if (!r.ok || !r.data) return setError(r.message || "Couldn't start setup. Try again.");
    setSetup(r.data);
    reset("scan");
  };

  const finish = async () => {
    setBusy(true);
    setError(null);
    const r = await post("/api/2fa/enable", { code });
    setBusy(false);
    if (!r.ok) return setError(r.message || "That code isn't right.");
    setRecoveryCodes((r.data?.recoveryCodes as string[]) ?? []);
    setSaved(false);
    onChanged(true);
    reset("codes");
  };

  const confirmAction = async () => {
    setBusy(true);
    setError(null);
    const r = await post(action === "disable" ? "/api/2fa/disable" : "/api/2fa/recovery-codes", { code });
    setBusy(false);
    if (!r.ok) return setError(r.message || "That code isn't right.");
    if (action === "disable") {
      onChanged(false);
      setOpen(false);
      toast.success("Two-factor authentication is off");
      return;
    }
    setRecoveryCodes((r.data?.recoveryCodes as string[]) ?? []);
    setSaved(false);
    reset("codes");
  };

  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(done);
    } catch {
      toast.error("Couldn't copy. Select the text and copy it by hand.");
    }
  };

  const download = () => {
    const blob = new Blob(
      [`OyaGist recovery codes\nEach code works once. Keep them somewhere safe.\n\n${recoveryCodes.join("\n")}\n`],
      { type: "text/plain" }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "oyagist-recovery-codes.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  const codeInput = (label: string) => (
    <Input
      aria-label={label}
      value={code}
      onChange={(e) => setCode(e.target.value)}
      autoFocus
      autoComplete="one-time-code"
      inputMode={step === "scan" ? "numeric" : "text"}
      maxLength={16}
      placeholder="123456"
      className="h-11 text-center font-mono text-lg tracking-widest"
      onKeyDown={(e) => {
        if (e.key === "Enter" && code.trim() && !busy) {
          e.preventDefault();
          void (step === "scan" ? finish() : confirmAction());
        }
      }}
    />
  );
  const errorBox = error && (
    <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">
      {error}
    </p>
  );

  return (
    <>
      <SettingsRow
        icon={<ShieldCheck size={20} />}
        label="Two-factor authentication"
        description={
          enabled
            ? "On. Signing in with a password also needs a code from your authenticator app"
            : "Ask for a code from an authenticator app when you sign in with a password"
        }
        onClick={openDialog}
        trailing={<span className="shrink-0 text-sm font-medium text-brand">{enabled ? "Manage" : "Set up"}</span>}
      />

      <ResponsiveDialog open={open} onOpenChange={onOpenChange} mobile="fullscreen">
        <ResponsiveDialogContent className="max-w-md">
          {step === "intro" && (
            <>
              <ResponsiveDialogHeader>
                <ResponsiveDialogTitle>Turn on two-factor authentication</ResponsiveDialogTitle>
                <ResponsiveDialogDescription>
                  After your password, you&apos;ll enter a 6-digit code from an authenticator app such as Google
                  Authenticator, Authy or 1Password. Someone who learns your password still can&apos;t sign in.
                </ResponsiveDialogDescription>
              </ResponsiveDialogHeader>
              <p className="text-sm text-muted-foreground">
                Passkeys and Google sign-in don&apos;t ask for a code: they have their own protection.
              </p>
              {errorBox}
              <Button onClick={start} disabled={busy} className="bg-brand text-white hover:bg-brand/90">
                {busy ? "Starting…" : "Continue"}
              </Button>
            </>
          )}

          {step === "scan" && setup && (
            <>
              <ResponsiveDialogHeader>
                <ResponsiveDialogTitle>Scan the code</ResponsiveDialogTitle>
                <ResponsiveDialogDescription>
                  Scan this with your authenticator app, then enter the 6-digit code it shows.
                </ResponsiveDialogDescription>
              </ResponsiveDialogHeader>
              <div className="flex flex-col items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={setup.qr} alt="QR code for your authenticator app" width={192} height={192} className="rounded-lg bg-white p-2" />
                <div className="w-full rounded-lg bg-muted px-3 py-2 text-center">
                  <p className="text-xs text-muted-foreground">Can&apos;t scan? Enter this key instead</p>
                  <p className="select-all grid grid-cols-4 gap-x-2 font-mono text-sm tracking-wider" aria-label="Setup key">
                    {setup.secret.match(/.{1,4}/g)?.map((group, i) => <span key={i}>{group}</span>)}
                  </p>
                  <div className="mt-1 flex justify-center gap-4 text-xs">
                    <button type="button" className="text-brand hover:underline" onClick={() => copy(setup.secret, "Key copied")}>
                      Copy key
                    </button>
                    <a className="text-brand hover:underline" href={setup.uri}>
                      Open in app
                    </a>
                  </div>
                </div>
              </div>
              {codeInput("6-digit code")}
              {errorBox}
              <Button onClick={finish} disabled={busy || !code.trim()} className="bg-brand text-white hover:bg-brand/90">
                {busy ? "Checking…" : "Turn on"}
              </Button>
            </>
          )}

          {step === "codes" && (
            <>
              <ResponsiveDialogHeader>
                <ResponsiveDialogTitle>Save your recovery codes</ResponsiveDialogTitle>
                <ResponsiveDialogDescription>
                  If you lose your phone, each of these signs you in once. They won&apos;t be shown again.
                </ResponsiveDialogDescription>
              </ResponsiveDialogHeader>
              <ul className="grid grid-cols-2 gap-2 rounded-lg bg-muted p-3 font-mono text-sm" aria-label="Recovery codes">
                {recoveryCodes.map((c) => (
                  <li key={c} className="select-all text-center">{c}</li>
                ))}
              </ul>
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={() => copy(recoveryCodes.join("\n"), "Codes copied")}>
                  <Copy size={16} className="mr-1.5" /> Copy
                </Button>
                <Button variant="outline" className="flex-1" onClick={download}>
                  <Download size={16} className="mr-1.5" /> Download
                </Button>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
                I&apos;ve saved these codes somewhere safe
              </label>
              <Button disabled={!saved} onClick={() => setOpen(false)} className="bg-brand text-white hover:bg-brand/90">
                Done
              </Button>
            </>
          )}

          {step === "manage" && (
            <>
              <ResponsiveDialogHeader>
                <ResponsiveDialogTitle>Two-factor authentication is on</ResponsiveDialogTitle>
                <ResponsiveDialogDescription>
                  {recoveryLeft === null
                    ? "Checking your recovery codes…"
                    : recoveryLeft === 0
                      ? "You have no recovery codes left. Get new ones so you can still sign in if you lose your phone."
                      : `You have ${recoveryLeft} recovery code${recoveryLeft === 1 ? "" : "s"} left.`}
                </ResponsiveDialogDescription>
              </ResponsiveDialogHeader>
              <Button variant="outline" onClick={() => { setAction("regenerate"); reset("confirm"); }}>
                Get new recovery codes
              </Button>
              <Button variant="destructive" onClick={() => { setAction("disable"); reset("confirm"); }}>
                Turn off two-factor
              </Button>
            </>
          )}

          {step === "confirm" && (
            <>
              <ResponsiveDialogHeader>
                <ResponsiveDialogTitle>{action === "disable" ? "Turn off two-factor" : "New recovery codes"}</ResponsiveDialogTitle>
                <ResponsiveDialogDescription>
                  Enter the 6-digit code from your app (or a recovery code) to continue.
                  {action === "regenerate" && " Your old recovery codes will stop working."}
                </ResponsiveDialogDescription>
              </ResponsiveDialogHeader>
              {codeInput("Authentication code")}
              {errorBox}
              <Button
                variant={action === "disable" ? "destructive" : "default"}
                disabled={busy || !code.trim()}
                onClick={confirmAction}
              >
                {busy ? "Checking…" : action === "disable" ? "Turn off" : "Get new codes"}
              </Button>
              <Button variant="ghost" onClick={() => reset("manage")}>Back</Button>
            </>
          )}
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </>
  );
}
