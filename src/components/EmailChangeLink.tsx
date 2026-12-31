"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import Wrapper from "./AccountComponentWrapper";
import { Button } from "./ui/button";

/**
 * The page behind the links in the email-change and account-deletion emails. Opening it changes nothing: the button does
 * (a POST), so a mail scanner that opens links cannot confirm or cancel on anyone's behalf.
 */
const COPY = {
  confirm: {
    endpoint: "/api/account/email/confirm",
    title: "Confirm your new email",
    intro: "Use this address as the email for your OyaGist account. For your security the change takes effect 24 hours after you confirm, and then every device signs in again with it.",
    button: "Confirm new email",
    done: "Confirmed. The change takes effect in 24 hours.",
    again: { href: "/accounts/login", label: "Back to sign in" },
  },
  cancel: {
    endpoint: "/api/account/email/cancel",
    title: "Cancel this email change",
    intro: "Stop the request to change the email on your OyaGist account. If you did not make it, change your password too.",
    button: "Cancel the change",
    done: "The change was cancelled. Your email stays as it is. If this was not you, change your password now.",
    again: { href: "/accounts/forgot-password", label: "Change my password" },
  },
  keep: {
    endpoint: "/api/account/delete/cancel",
    title: "Keep your account",
    intro: "Stop the request to delete your OyaGist account. If you did not make it, change your password too.",
    button: "Keep my account",
    done: "Your account will not be deleted. If you did not ask for this, change your password now.",
    again: { href: "/accounts/forgot-password", label: "Change my password" },
  },
} as const;

const EmailChangeLink: React.FC<{ mode: keyof typeof COPY }> = ({ mode }) => {
  const copy = COPY[mode];
  const token = useSearchParams()?.get("token") ?? "";
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const submit = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(copy.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "Something went wrong. Please try again.");
      const applyAt = data?.data?.applyAt;
      setDone(
        mode === "confirm" && typeof applyAt === "number"
          ? `Confirmed. Your email changes on ${new Date(applyAt).toLocaleString()}. Until then, keep signing in with your current email.`
          : copy.done
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Wrapper
      backHref="/accounts/login?step=login"
      header={
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-bold tracking-tight">{copy.title}</h1>
          {!done && <p className="text-sm text-muted-foreground">{copy.intro}</p>}
        </div>
      }
      body={
        done ? (
          <div className="space-y-3">
            <p className="text-sm" role="status">{done}</p>
            <Button render={<Link href={copy.again.href} />} className="h-10 w-full bg-brand font-semibold text-white hover:bg-brand/90">
              {copy.again.label}
            </Button>
          </div>
        ) : !token ? (
          <p className="text-sm text-destructive" role="alert">This link is incomplete. Open it again from the email.</p>
        ) : (
          <div className="space-y-3">
            {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
            <Button
              onClick={submit}
              disabled={loading}
              className="h-10 w-full bg-brand font-semibold text-white hover:bg-brand/90"
            >
              {loading ? <div className="loader show"></div> : <span>{copy.button}</span>}
            </Button>
          </div>
        )
      }
    />
  );
};

export default EmailChangeLink;
