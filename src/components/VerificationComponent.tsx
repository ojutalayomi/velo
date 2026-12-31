"use client";
import { useBadge } from "@/lib/badgeStore";
import { cn } from "@/lib/utils";
import { BADGE_COLORS, BADGE_ICONS, DEFAULT_BADGE, readBadge } from "@/lib/verificationBadges";

/** One particular badge. To show someone's own badge use `Statuser`. */
export function BadgeMark({ badge, className }: { badge?: string; className?: string }) {
  const { icon, color } = readBadge(badge) ?? readBadge(DEFAULT_BADGE)!;
  return (
    <svg viewBox="0 0 24 24" data-badge={`${icon}:${color}`} className={cn("size-4 fill-current", BADGE_COLORS[color].className, className)}>
      <path fillRule="evenodd" clipRule="evenodd" d={BADGE_ICONS[icon].path} />
    </svg>
  );
}

/** The verified badge beside a name: the one of the package that person (`userId`) is on. */
export function Statuser({ userId, className }: { userId?: string; className?: string }) {
  return <BadgeMark badge={useBadge(userId)} className={className} />;
}
