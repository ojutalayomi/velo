"use client";
import { Building2, CalendarCheck, ShieldCheck, UserCheck, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type ReactNode, type RefObject } from "react";
import { useMediaQuery } from "usehooks-ts";

import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Popover, PopoverArrow, PopoverContent, PopoverDescription, PopoverTitle } from "@/components/ui/popover";
import { MOBILE_QUERY } from "@/components/ui/responsive-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Statuser } from "@/components/VerificationComponent";
import type { VerificationAbout } from "@/lib/verificationAbout";

const FAILED = "Could not load this. Check your connection and try again.";

/**
 * The badge as a button that explains itself: a drawer on phones, a small card beside the
 * badge (no dimmed page) on larger screens. Not for places where the badge sits inside a link or another button: use `Statuser` there.
 */
export function VerifiedBadge({ userId, name, className }: { userId: string; name?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  // The card is only added once asked for: a feed has many badges.
  const buttonRef = useRef<HTMLButtonElement>(null);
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
    // Posts are clickable: nothing pressed here, or in the card, may open the post behind it.
    <span className="inline-flex shrink-0" onClick={(event) => event.stopPropagation()}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={name ? `About ${name}'s verified badge` : "About this verified badge"}
        onClick={() => (open ? setOpen(false) : void show())}
        // The badge is small: the area that can be tapped reaches past it.
        className="relative cursor-pointer rounded-full after:absolute after:-inset-2.5 after:content-['']"
      >
        <Statuser userId={userId} className={className} />
      </button>
      {used && (
        <BadgeCard
          open={open}
          onOpenChange={setOpen}
          buttonRef={buttonRef}
          title={
            <span className="flex items-center gap-2">
              <Statuser userId={userId} className="size-5 shrink-0" />
              Verified account
            </span>
          }
          description={about ? `${about.name} (@${about.username})` : (name ?? "About this badge")}
        >
          {error ? (
            <p role="alert" className="text-sm text-muted-foreground">
              {error}
            </p>
          ) : about ? (
            <Details about={about} onNavigate={() => setOpen(false)} />
          ) : (
            <div className="space-y-3" aria-busy="true">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          )}
        </BadgeCard>
      )}
    </span>
  );
}

function BadgeCard({
  open,
  onOpenChange,
  buttonRef,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  buttonRef: RefObject<HTMLButtonElement | null>;
  title: ReactNode;
  description: string;
  children: ReactNode;
}) {
  const isPhone = useMediaQuery(MOBILE_QUERY);
  if (isPhone) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent className="max-h-[90vh]">
          <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-4 pb-[max(2rem,env(safe-area-inset-bottom))]">
            <DrawerHeader className="px-0">
              <DrawerTitle>{title}</DrawerTitle>
              <DrawerDescription className="text-left text-sm text-muted-foreground">{description}</DrawerDescription>
            </DrawerHeader>
            {children}
          </div>
        </DrawerContent>
      </Drawer>
    );
  }
  return (
    <Popover
      open={open}
      onOpenChange={(next, details) => {
        // A press on the badge is the button's to handle: closing here too would make its click reopen the card.
        if (!next && details.reason === "outside-press" && buttonRef.current?.contains(details.event.target as Node)) {
          details.cancel();
          return;
        }
        onOpenChange(next);
      }}
    >
      <PopoverContent
        anchor={buttonRef}
        finalFocus={buttonRef}
        sideOffset={12}
        collisionPadding={12}
        className="w-80 max-w-(--available-width) p-0 text-left"
      >
        <PopoverArrow />
        <div className="max-h-(--available-height) space-y-4 overflow-y-auto p-4">
          <div className="space-y-1">
            <PopoverTitle className="text-base font-semibold">{title}</PopoverTitle>
            <PopoverDescription className="wrap-break-word text-sm text-muted-foreground">{description}</PopoverDescription>
          </div>
          {children}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Details({ about, onNavigate }: { about: VerificationAbout; onNavigate: () => void }) {
  const { affiliation, affiliateCount } = about;
  const since = about.since
    ? new Date(about.since).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })
    : null;
  return (
    <ul className="space-y-4 text-left">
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
          <Link
            href={`/${affiliation.username}`}
            onClick={onNavigate}
            className="inline-flex items-center gap-1 text-brand hover:underline"
          >
            {affiliation.name}
            <Statuser userId={affiliation._id} className="size-3.5 shrink-0" />
          </Link>
        </Fact>
      )}
      {about.organization && (
        <Fact icon={Users} label="Affiliates">
          {affiliateCount ? (
            <Link href={`/${about.username}/affiliates`} onClick={onNavigate} className="text-brand hover:underline">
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
