"use client";
import { Clock, Loader2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import React, { Suspense, useEffect, useState } from "react";

import { SettingsHeader, Switch } from "@/components/settings/SettingsUI";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { BadgeMark } from "@/components/VerificationComponent";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { useAppSelector } from "@/redux/hooks";
import { formatPeriod, formatPrice, type VerificationPackage, type VerificationStatus } from "@/lib/verificationRules";

const CARD = "rounded-2xl border bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950";
const MUTED = "text-sm text-gray-500 dark:text-gray-400";

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

const priceLine = (pkg: VerificationPackage) =>
  pkg.price === 0
    ? pkg.months === null ? "Free" : `Free for ${formatPeriod(pkg.months)}`
    : `${formatPrice(pkg.price)} for ${formatPeriod(pkg.months)}`;

async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`/api/verification${path}`, {
    method,
    cache: "no-store",
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.message || "Something went wrong. Try again.");
  return json?.data as T;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Try again.");

function VerificationPage() {
  const router = useRouter();
  const reference = useSearchParams()?.get("reference") ?? null;
  const [status, setStatus] = useState<VerificationStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [autoRenew, setAutoRenew] = useState(false);
  const [ask, setAsk] = useState<"withdraw" | "stop" | null>(null);

  // Back from Paystack the payment is checked first, so the page shows its result.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (reference) {
          const { status: paid } = await request<{ status: string }>("/confirm", "POST", { reference });
          if (paid === "paid") {
            // A full load, so the badge shows everywhere in the app.
            window.location.replace("/account/verification");
            return;
          }
          if (alive) {
            if (paid === "failed") toast.error("The payment didn't go through. You were not charged.");
            else toast("Your payment isn't complete yet. The badge appears once it is.");
            router.replace("/account/verification");
          }
        }
        const next = await request<VerificationStatus>("");
        if (alive) setStatus(next);
      } catch (e) {
        if (alive) setError(messageOf(e));
      }
    })();
    return () => {
      alive = false;
    };
  }, [reference, router]);

  const run = async (job: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await job();
    } catch (e) {
      toast.error(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const pay = () =>
    run(async () => {
      const { url } = await request<{ url: string | null }>("/checkout", "POST", { autoRenew });
      window.location.assign(url ?? "/account/verification");
    });
  const withdraw = () => run(async () => setStatus(await request<VerificationStatus>("", "DELETE")));
  const stopRenewal = () =>
    run(async () => {
      await request("/auto-renew", "DELETE");
      setStatus(await request<VerificationStatus>(""));
      toast.success("Automatic renewal is off");
    });

  if (error) {
    return (
      <div role="alert" className={cn(CARD, "text-sm")}>
        {error}
      </div>
    );
  }
  if (!status) {
    return (
      <div className="space-y-3" aria-busy="true">
        {reference && <p className={MUTED}>Checking your payment…</p>}
        <Skeleton className="h-28 w-full rounded-2xl" />
        <Skeleton className="h-28 w-full rounded-2xl" />
      </div>
    );
  }

  const { current, request: application } = status;
  const pkg = application?.package ?? null;
  const waitingToPay = status.canCheckout && pkg !== null;

  return (
    <>
      {status.nameCheck && (
        <section className={cn(CARD, "flex items-start gap-3")}>
          <Clock className="mt-0.5 size-6 shrink-0 text-gray-500" />
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">
              {status.nameCheck.status === "waiting" ? "We're checking your new name" : "Your new name wasn't approved"}
            </h2>
            {status.nameCheck.note && <p className="mt-1 whitespace-pre-wrap wrap-break-word text-sm">{status.nameCheck.note}</p>}
            <p className={cn(MUTED, "mt-1")}>
              {current ? "Your badge is hidden for now. " : "You can pay once your name is approved. "}
              {status.nameCheck.status === "waiting" ? "We'll email you when there's a decision. " : "You can choose another name. "}
              Or change back to {status.nameCheck.approved.name} (@{status.nameCheck.approved.username}) and
              {current ? " your badge returns at once." : " carry on at once."}
            </p>
            {current?.expiresAt && <p className={cn(MUTED, "mt-1")}>Your current period still ends on {day(current.expiresAt)}.</p>}
            <Button size="sm" variant="outline" className="mt-3" onClick={() => router.push("/account/personal-info")}>
              Change my name
            </Button>
          </div>
        </section>
      )}

      {status.verified && (
        <section className={cn(CARD, "flex items-start gap-3")}>
          <BadgeMark badge={current?.badge} className="mt-0.5 size-6 shrink-0" />
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">You&apos;re verified</h2>
            <p className={MUTED}>
              {current?.packageName ? `${current.packageName}. ` : ""}
              {current?.expiresAt ? `Your badge lasts until ${day(current.expiresAt)}.` : "Your badge has no end date."}
            </p>
            {current?.reviewFrom && !status.canApply && application?.status !== "pending" && !status.canCheckout && (
              <p className={cn(MUTED, "mt-1")}>
                Government badges are reviewed each period. You can apply for the next one from {day(current.reviewFrom)}.
              </p>
            )}
            {current?.autoRenew && current.expiresAt && (
              <div className="mt-3 border-t pt-3 dark:border-zinc-800">
                <p className="text-sm">
                  Renews automatically: {formatPrice(current.autoRenew.amount)} for {formatPeriod(current.autoRenew.months)}, charged
                  to {current.autoRenew.brand || "your card"} ending {current.autoRenew.last4} in the last day before{" "}
                  {day(current.expiresAt)}.
                </p>
                <Button size="sm" variant="outline" className="mt-2" disabled={busy} onClick={() => setAsk("stop")}>
                  Turn off automatic renewal
                </Button>
              </div>
            )}
          </div>
        </section>
      )}

      {application?.status === "pending" && (
        <section className={cn(CARD, "flex items-start gap-3")}>
          <Clock className="mt-0.5 size-6 shrink-0 text-gray-500" />
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">We&apos;re reviewing your application</h2>
            <p className={MUTED}>
              {pkg ? `Package: ${pkg.name}. ` : ""}We&apos;ll email you when there&apos;s a decision. You don&apos;t pay anything before that.
            </p>
            <Button size="sm" variant="outline" className="mt-3" disabled={busy} onClick={() => setAsk("withdraw")}>
              Withdraw application
            </Button>
          </div>
        </section>
      )}

      {application?.status === "rejected" && (!status.verified || current?.reviewFrom) && (
        <section className={CARD}>
          <h2 className="font-semibold">Your last application wasn&apos;t approved</h2>
          {application.note && <p className="mt-1 whitespace-pre-wrap wrap-break-word text-sm">{application.note}</p>}
          <p className={cn(MUTED, "mt-1")}>
            {application.canReapplyAt ? `You can apply again from ${day(application.canReapplyAt)}.` : "You can apply again now."}
          </p>
        </section>
      )}

      {waitingToPay && pkg && !current?.autoRenew && (
        <section className={cn(CARD, "space-y-3")}>
          <div>
            <h2 className="font-semibold">{current ? "Renew your verification" : status.verified ? "Renew" : "You're approved"}</h2>
            <p className={MUTED}>
              {pkg.name}: {priceLine(pkg)}.{" "}
              {current ? "The new period starts when the current one ends." : "Your badge appears as soon as this is done."}
            </p>
          </div>
          {pkg.price > 0 && !pkg.government && (
            <div className="flex items-start justify-between gap-3 rounded-xl border p-3 dark:border-zinc-800">
              <div>
                <p className="text-sm font-medium">Renew automatically</p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {autoRenew
                    ? `We'll charge ${formatPrice(pkg.price)} to the same card every ${formatPeriod(pkg.months).replace(/^1 /, "")} until you turn this off here. Card payments only.`
                    : "Off: we'll remind you before it ends, and nothing is charged. Pay by card, bank transfer or USSD."}
                </p>
              </div>
              <Switch checked={autoRenew} onChange={() => setAutoRenew((on) => !on)} label="Renew automatically" disabled={busy} />
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={pay}>
              {busy && <Loader2 className="size-4 animate-spin" />}
              {pkg.price > 0 ? `Pay ${formatPrice(pkg.price)}` : current ? "Renew for free" : "Get my badge"}
            </Button>
            {!current && (
              <Button variant="outline" disabled={busy} onClick={() => setAsk("withdraw")}>
                Choose another package
              </Button>
            )}
          </div>
          {pkg.price > 0 && <p className="text-xs text-gray-500 dark:text-gray-400">You pay on Paystack&apos;s secure page.</p>}
        </section>
      )}

      {application?.status === "approved" && !status.verified && !status.canCheckout && !status.nameCheck && !status.canApply && (
        <section className={CARD}>
          <h2 className="font-semibold">You&apos;re approved</h2>
          <p className={MUTED}>Payments aren&apos;t available right now. Please check back later.</p>
        </section>
      )}

      {status.canApply && <ApplicationForm packages={status.packages} review={current !== null} onApplied={setStatus} />}

      <AlertDialog open={ask !== null} onOpenChange={(open) => !open && setAsk(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{ask === "stop" ? "Turn off automatic renewal?" : "Withdraw your application?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {ask === "stop"
                ? "Your card won't be charged again. You keep your badge until the current period ends."
                : "You'll need to apply again and be reviewed again."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={() => void (ask === "stop" ? stopRenewal() : withdraw())}>
              {ask === "stop" ? "Turn off" : "Withdraw"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function ApplicationForm({
  packages: offered,
  review,
  onApplied,
}: {
  packages: VerificationPackage[];
  /** A running government badge is up for its next review. */
  review: boolean;
  onApplied: (status: VerificationStatus) => void;
}) {
  // An account that signed up as an organization sees organization packages first, with its name filled in.
  const account = useAppSelector((state) => state.user.userdata);
  const signedUpAsOrganization = account.accountType === "organization";
  const packages = signedUpAsOrganization
    ? [...offered].sort((a, b) => Number(b.kind === "organization") - Number(a.kind === "organization"))
    : offered;
  const [packageId, setPackageId] = useState(packages.length === 1 ? packages[0]._id : "");
  const [fullName, setFullName] = useState("");
  // `null` until typed in: the account may load after this form does.
  const [typedOrganization, setOrganization] = useState<string | null>(null);
  const organization = typedOrganization ?? (signedUpAsOrganization ? (account.name ?? "") : "");
  const [reason, setReason] = useState("");
  const [links, setLinks] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const chosen = packages.find((p) => p._id === packageId);

  if (packages.length === 0) {
    return (
      <section className={CARD}>
        <h2 className="font-semibold">Verification isn&apos;t open yet</h2>
        <p className={MUTED}>There are no packages to apply for right now. Please check back later.</p>
      </section>
    );
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const body = { packageId, fullName, organization, reason, links: links.split(/\s+/).filter(Boolean) };
      onApplied(await request<VerificationStatus>("", "POST", body));
      toast.success("Application sent");
    } catch (e) {
      setProblem(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="px-1">
        <h2 className="font-semibold">{review ? "Time for your next review" : "Get verified"}</h2>
        <p className={MUTED}>
          {review
            ? "Government badges are reviewed each period. Apply again to show you still hold this position. You keep your badge while we check, until the current period ends."
            : "A badge tells people your account is really you. Verified accounts can also write longer posts and edit them for 24 hours. Choose a package and tell us who you are; you only pay once you're approved."}
        </p>
      </div>

      <fieldset className="space-y-2">
        <legend className="sr-only">Package</legend>
        {packages.map((p) => (
          <label
            key={p._id}
            className={cn(CARD, "flex cursor-pointer items-start gap-3", packageId === p._id && "border-brand dark:border-brand")}
          >
            <input
              type="radio"
              name="package"
              value={p._id}
              checked={packageId === p._id}
              onChange={() => setPackageId(p._id)}
              className="mt-1 accent-brand"
            />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="flex items-center gap-1 font-medium">
                  {p.name}
                  <BadgeMark badge={p.badge} className="shrink-0" />
                </span>
                <span className="text-sm font-semibold">{priceLine(p)}</span>
              </span>
              <span className={cn(MUTED, "block")}>
                {p.kind === "organization" ? "For organizations. " : "For individuals. "}
                {p.description}
              </span>
            </span>
          </label>
        ))}
      </fieldset>

      {chosen && (
        <div className={cn(CARD, "space-y-4")}>
          <Field id="v-name" label={chosen.kind === "organization" ? "Your full name (contact person)" : "Your full name"}>
            <Input id="v-name" value={fullName} maxLength={100} autoComplete="name" required onChange={(e) => setFullName(e.target.value)} />
          </Field>
          {chosen.kind === "organization" && (
            <Field id="v-org" label="Organization name">
              <Input id="v-org" value={organization} maxLength={100} required onChange={(e) => setOrganization(e.target.value)} />
            </Field>
          )}
          <Field id="v-reason" label="Why should this account be verified?">
            <Textarea id="v-reason" value={reason} minLength={20} maxLength={1000} rows={4} required onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Field id="v-links" label="Links that show who you are" hint="Your website, other profiles or news about you. One per line, up to 5. Don't send ID documents.">
            <Textarea id="v-links" value={links} rows={3} required placeholder="https://" onChange={(e) => setLinks(e.target.value)} />
          </Field>
          {problem && (
            <p role="alert" className="text-sm text-destructive">
              {problem}
            </p>
          )}
          <Button type="submit" disabled={busy}>
            {busy ? "Sending..." : "Send application"}
          </Button>
        </div>
      )}
    </form>
  );
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-gray-500 dark:text-gray-400">{hint}</p>}
    </div>
  );
}

export default function Page() {
  return (
    <div className="max-h-screen w-full overflow-auto">
      <SettingsHeader title="Verification" backTo="/general" />
      <main className="mx-auto mb-20 max-w-2xl space-y-4 p-4 tablets:mb-6">
        <Suspense fallback={<Skeleton className="h-28 w-full rounded-2xl" />}>
          <VerificationPage />
        </Suspense>
      </main>
    </div>
  );
}
