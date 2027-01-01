"use client";

import { MouseEventHandler, useState } from "react";
import { useSelector } from "react-redux";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import type { RootState } from "@/redux/store";

import { StatusViewer } from "./StatusViewer";

/**
 * A person's avatar that shows their status: a coloured ring while they have one you haven't seen,
 * a grey ring once you have, and tapping it opens their status. Without a status it is a plain
 * avatar and `onClick` (open their info, say) runs instead.
 */
export function UserStatusAvatar({
  userId,
  name,
  src,
  className,
  onClick,
}: {
  userId: string | undefined;
  name: string;
  src?: string;
  /** Size of the avatar itself, e.g. `size-9`. */
  className?: string;
  onClick?: MouseEventHandler<HTMLButtonElement> | undefined;
}) {
  const group = useSelector((state: RootState) =>
    userId ? state.status.groups.find((candidate) => candidate.user._id === userId) : undefined
  );
  const [viewing, setViewing] = useState(false);
  const hasStatus = !!group && group.statuses.length > 0;

  const label = hasStatus
    ? `View ${name}'s status${group.hasUnviewed ? " (new)" : ""}`
    : `${name}'s info`;

  return (
    <>
      <button
        type="button"
        aria-label={label}
        onClick={(e) => (hasStatus ? setViewing(true) : onClick?.(e))}
        className="shrink-0 rounded-full outline-hidden focus-visible:ring-2 focus-visible:ring-brand/60"
      >
        <span
          className={cn(
            "block rounded-full",
            hasStatus && "p-0.5 ring-2",
            hasStatus && (group.hasUnviewed ? "ring-brand" : "ring-muted-foreground/40")
          )}
        >
          <Avatar className={cn("size-9", className)}>
            <AvatarImage src={src} alt="" />
            <AvatarFallback className="capitalize">{name.slice(0, 2)}</AvatarFallback>
          </Avatar>
        </span>
      </button>
      {viewing && hasStatus && (
        <StatusViewer
          groups={[group]}
          initialGroupIndex={0}
          initialStatusIndex={Math.max(
            0,
            group.statuses.findIndex((status) => !status.viewed)
          )}
          onClose={() => setViewing(false)}
        />
      )}
    </>
  );
}
