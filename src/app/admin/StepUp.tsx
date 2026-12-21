"use client";
import { startAuthentication } from "@simplewebauthn/browser";
import { ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "@/lib/toast";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function StepUp({ otpAvailable = false }: { otpAvailable?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [useCode, setUseCode] = useState(false);
  const [code, setCode] = useState("");

  const verifyCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || !code.trim()) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin/stepup/otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.message || "Verification failed");
      toast.success("Verified");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Verification failed");
      setBusy(false);
    }
  };

  const verify = async () => {
    setBusy(true);
    setError("");
    try {
      const optRes = await fetch("/api/admin/stepup/options", { method: "POST" });
      const opts = await optRes.json();
      if (!optRes.ok) throw new Error(opts.message || "Could not start verification");

      const response = await startAuthentication({ optionsJSON: opts });
      const res = await fetch("/api/admin/stepup/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ response }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.message || "Failed");
      toast.success("Verified");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Verification failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto mt-16 flex max-w-sm flex-col items-center gap-4 rounded-3xl bg-white p-8 text-center shadow-xs ring-1 ring-black/5 dark:bg-zinc-900 dark:ring-white/10 max-sm:mx-4">
      <div className="flex size-14 items-center justify-center rounded-2xl bg-brand/10 text-brand">
        <ShieldCheck className="size-7" />
      </div>
      <h1 className="text-xl font-bold tracking-tight">Verify it&apos;s you</h1>
      <p className="text-sm text-gray-500 dark:text-gray-400">
        {useCode
          ? "Enter the 6-digit code from your authenticator app (or a recovery code). Access lasts 15 minutes."
          : "Confirm with your passkey to open the admin area. Access lasts 15 minutes."}
      </p>
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {useCode ? (
        <form onSubmit={verifyCode} className="flex w-full flex-col gap-3" noValidate>
          <Input
            aria-label="Authentication code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoFocus
            autoComplete="one-time-code"
            inputMode="text"
            maxLength={16}
            placeholder="123456"
            className="h-11 text-center font-mono text-lg tracking-widest"
          />
          <Button type="submit" disabled={busy || !code.trim()} className="w-full">
            {busy ? "Checking..." : "Verify code"}
          </Button>
        </form>
      ) : (
        <Button onClick={verify} disabled={busy} className="w-full">
          {busy ? "Waiting for passkey..." : "Verify with passkey"}
        </Button>
      )}
      {otpAvailable && (
        <button
          type="button"
          className="text-sm font-medium text-brand hover:underline"
          onClick={() => {
            setUseCode((v) => !v);
            setError("");
            setCode("");
          }}
        >
          {useCode ? "Use a passkey instead" : "Use an authentication code instead"}
        </button>
      )}
    </div>
  );
}
