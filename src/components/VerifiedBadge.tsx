"use client";
import { Building2, CalendarCheck, ShieldCheck, UserCheck, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Statuser } from "@/components/VerificationComponent";
import type { VerificationAbout } from "@/lib/verificationAbout";

const FAILED = "Could not load this. Check your connection and try again.";

/**
 * The badge as a button that explains itself: a drawer on phones, a dialog on larger screens. Not for
 * places where the badge sits inside a link or another button: use `Statuser` there.
 */
export function VerifiedBadge({ userId, name, className }: { userId: string; name?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  // The dialog is only added once asked for: a feed has many badges.
  const [used, setUsed] = useState(false);
  const [about, setAbout] = useState<VerificationAbout | null>(null);
  const [error, setError] = useState<string | null>(null);

  const show = async () => {
    setUsed(true);
    setOpen(true);
    setError(null);
    try {
      const res = await fetch(`/api/verification/about?userId=${encodeURIComponent(userId)}`);
      const json = await res.json().catch(() => null);
      if (res.ok && json?.data) setAbout(json.data);
      else {
        setAbout(null);
        setError(res.status === 404 ? json?.message || FAILED : FAILED);
      }
    } catch {
      setAbout(null);
      setError(FAILED);
    }
  };

  return (
    // Posts are clickable: nothing pressed here, or in the drawer, may open the post behind it.
    <span className="inline-flex shrink-0" onClick={(event) => event.stopPropagation()}>
      <button
        type="button"
        aria-label={name ? `About ${name}'s verified badge` : "About this verified badge"}
        onClick={show}
        // The badge is small: the area that can be tapped reaches past it.
        className="relative cursor-pointer rounded-full after:absolute after:-inset-2.5 after:content-['']"
      >
        <Statuser userId={userId} className={className} />
      </button>
      {used && (
        <ResponsiveDialog open={open} onOpenChange={setOpen}>
          <ResponsiveDialogContent className="max-w-sm">
            <ResponsiveDialogHeader>
              <ResponsiveDialogTitle>
                <span className="flex items-center gap-2">
                  <Statuser userId={userId} className="size-5 shrink-0" />
                  Verified account
                </span>
              </ResponsiveDialogTitle>
              <ResponsiveDialogDescription className="text-left text-sm text-muted-foreground">
                {about ? `${about.name} (@${about.username})` : (name ?? "About this badge")}
              </ResponsiveDialogDescription>
            </ResponsiveDialogHeader>
            {error ? (
              <p role="alert" className="pb-2 text-sm text-muted-foreground">
                {error}
              </p>
            ) : about ? (
              <Details about={about} />
            ) : (
              <div className="space-y-3 pb-2" aria-busy="true">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            )}
          </ResponsiveDialogContent>
        </ResponsiveDialog>
      )}
    </span>
  );
}

function Details({ about }: { about: VerificationAbout }) {
  const { affiliation, affiliateCount } = about;
  const since = about.since
    ? new Date(about.since).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })
    : null;
  return (
    <ul className="space-y-4 pb-2 text-left">
      <Fact icon={about.organization ? Building2 : UserCheck} label="Type">
        {about.type}
      </Fact>
      <Fact icon={CalendarCheck} label="Verified since">
        {since ?? "Before we kept dates"}
      </Fact>
      {about.reviewed && (
        <Fact icon={ShieldCheck} label="How">
          OyaGist reviewed an application for this account.
        </Fact>
      )}
      {affiliation && (
        <Fact icon={Building2} label="Affiliated with">
          <Link href={`/${affiliation.username}`} className="inline-flex items-center gap-1 text-brand hover:underline">
            {affiliation.name}
            <Statuser userId={affiliation._id} className="size-3.5 shrink-0" />
          </Link>
        </Fact>
      )}
      {about.organization && (
        <Fact icon={Users} label="Affiliates">
          {affiliateCount ? (
            <Link href={`/${about.username}/affiliates`} className="text-brand hover:underline">
              See {affiliateCount === 1 ? "the 1 person" : `all ${affiliateCount} people`} listed
            </Link>
          ) : (
            "No one is listed yet."
          )}
        </Fact>
      )}
    </ul>
  );
}

function Fact({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <Icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0">
        <span className="block text-xs text-muted-foreground">{label}</span>
        <span className="block wrap-break-word text-sm font-medium text-foreground">{children}</span>
      </span>
    </li>
  );
}
