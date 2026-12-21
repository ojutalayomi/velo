"use client";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { UserData } from "@/lib/types/user";

import { ChallengeExpiredError, verifyTwoFactorLogin } from "../SignInController";

/**
 * The second step of signing in for an account with two-factor on: the six-digit code from the
 * authenticator app, or a recovery code for someone who lost their phone.
 */
export function TwoFactorStep({
  challenge,
  onDone,
  onBack,
}: {
  challenge: string;
  onDone: (user: UserData) => Promise<void> | void;
  /** Back to the password form (also what a timed-out challenge does, with the message left showing). */
  onBack: (message?: string) => void;
}) {
  const [useRecovery, setUseRecovery] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading) return;
    if (!code.trim()) return setError(useRecovery ? "Enter a recovery code" : "Enter the 6-digit code");
    setLoading(true);
    setError(null);
    try {
      await onDone(await verifyTwoFactorLogin(challenge, code));
    } catch (e) {
      if (e instanceof ChallengeExpiredError) return onBack(e.message);
      setError((e as Error)?.message || "Couldn't check that code. Please try again.");
      setLoading(false);
    }
  };

  return (
    <form className="space-y-3" onSubmit={submit} noValidate>
      <p className="text-sm text-muted-foreground">
        {useRecovery
          ? "Enter one of the recovery codes you saved when you turned on two-factor. Each works once."
          : "Open your authenticator app and enter the 6-digit code for OyaGist."}
      </p>
      <Input
        key={useRecovery ? "recovery" : "code"}
        aria-label={useRecovery ? "Recovery code" : "Authentication code"}
        name="code"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        autoFocus
        autoComplete="one-time-code"
        inputMode={useRecovery ? "text" : "numeric"}
        maxLength={useRecovery ? 16 : 7}
        placeholder={useRecovery ? "xxxxx-xxxxx" : "123456"}
        className="h-11 text-center font-mono text-lg tracking-widest"
      />
      {error && (
        <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">
          {error}
        </div>
      )}
      <Button
        type="submit"
        className="h-10 w-full bg-brand font-semibold text-white shadow-xs transition-all hover:bg-brand/90 active:scale-[0.98]"
        disabled={loading}
      >
        {loading ? <div className="loader show" /> : <span>Verify</span>}
      </Button>
      <div className="flex items-center justify-between text-xs">
        <button
          type="button"
          className="text-muted-foreground transition-colors hover:text-brand"
          onClick={() => {
            setUseRecovery((v) => !v);
            setCode("");
            setError(null);
          }}
        >
          {useRecovery ? "Use the app instead" : "Use a recovery code"}
        </button>
        <button type="button" className="text-muted-foreground transition-colors hover:text-brand" onClick={() => onBack()}>
          Back to sign in
        </button>
      </div>
    </form>
  );
}
