"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import Wrapper from "./AccountComponentWrapper";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

import { accountLinks } from "@/lib/accountLinks";
import { isValidPassword, PASSWORD_RULE_MESSAGE } from "@/lib/passwordPolicy";

const ResetPassword: React.FC = () => {
  const params = useSearchParams();
  const token = params?.get("token") ?? "";
  const welcome = params?.get("welcome") === "1";

  // An organization that just signed up: the way to its badge, through the sign-in it needs first.
  const organization = welcome && params?.get("for") === "organization";

  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // Ask the server whether the link is still good before showing the form. Only a clear "no" blocks:
  // if the check itself fails (offline, rate limit) the form shows and the submit decides.
  const [link, setLink] = useState<"checking" | "valid" | "invalid">("checking");

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    fetch("/api/reset-password/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        setLink(response.ok && data.valid === false ? "invalid" : "valid");
      })
      .catch((err) => {
        if (err?.name !== "AbortError") setLink("valid");
      });
    return () => controller.abort();
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== again) return setError("Passwords do not match");
    if (!isValidPassword(password)) return setError(PASSWORD_RULE_MESSAGE);
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
      setDone(data.message || "Your password has been changed.");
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
          <h1 className="text-xl font-bold tracking-tight">
            {welcome ? "Email confirmed. Choose a password" : "Choose a new password"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {welcome
              ? "Pick the password you will sign in with."
              : "Use a password you have not used elsewhere."}
          </p>
        </div>
      }
      body={
        done ? (
          <div className="space-y-3">
            <p className="text-sm" role="status">{done}</p>
            {organization && (
              <>
                <p className="text-sm text-muted-foreground">
                  Apply for verification to get a badge and the Organization label on your profile. We&apos;ll ask you to
                  sign in first.
                </p>
                <Button
                  render={<Link href={accountLinks("/account/verification").login} />}
                  className="h-10 w-full bg-brand font-semibold text-white hover:bg-brand/90"
                >
                  Apply for verification
                </Button>
              </>
            )}
            <Button
              render={<Link href="/accounts/login" />}
              variant={organization ? "outline" : "default"}
              className={organization ? "h-10 w-full font-semibold" : "h-10 w-full bg-brand font-semibold text-white hover:bg-brand/90"}
            >
              Sign in
            </Button>
          </div>
        ) : !token ? (
          <p className="text-sm text-destructive">
            This link is incomplete.{" "}
            <Link className="font-medium text-brand hover:underline" href="/accounts/forgot-password">
              Request a new one
            </Link>
          </p>
        ) : link === "checking" ? (
          <div className="flex justify-center py-6" role="status" aria-label="Checking your link">
            <div className="loader show"></div>
          </div>
        ) : link === "invalid" ? (
          <div className="space-y-3">
            <p className="text-sm text-destructive" role="alert">
              This link has expired or was already used.
            </p>
            <Button
              render={<Link href="/accounts/forgot-password" />}
              className="h-10 w-full bg-brand font-semibold text-white hover:bg-brand/90"
            >
              Request a new link
            </Button>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={handleSubmit}>
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium" htmlFor="new-password">New password</label>
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={loading}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium" htmlFor="new-password-again">Enter it again</label>
              <Input
                id="new-password-again"
                type="password"
                autoComplete="new-password"
                value={again}
                onChange={(e) => setAgain(e.target.value)}
                disabled={loading}
                required
              />
              {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
            </div>
            <Button
              type="submit"
              className="h-10 w-full bg-brand font-semibold text-white shadow-xs hover:bg-brand/90 active:scale-[0.98] transition-all"
              disabled={loading}
            >
              {loading ? <div className="loader show"></div> : <span>Change password</span>}
            </Button>
          </form>
        )
      }
    />
  );
};

export default ResetPassword;
