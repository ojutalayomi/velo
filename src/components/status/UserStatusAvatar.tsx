"use client";

import { CircleDashed, UserRound } from "lucide-react";
import { MouseEventHandler, SyntheticEvent, useState } from "react";
import { useSelector } from "react-redux";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { cn } from "@/lib/utils";
import type { RootState } from "@/redux/store";

import { StatusViewer } from "./StatusViewer";

const stop = (event: SyntheticEvent) => event.stopPropagation();

const CHOICE =
  "flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-3 text-left text-base font-medium transition-colors hover:bg-muted sm:text-sm [&_svg]:size-5 [&_svg]:shrink-0 [&_svg]:text-brand";

/**
 * A person's avatar that shows their status: a coloured ring while they have one you haven't seen,
 * and tapping it opens that status. Once all is seen the ring is grey and a tap asks: the status
 * again, or `onClick` (their profile card, say). Without a status `onClick` runs at once.
 */
export function UserStatusAvatar({
  userId,
  name,
  src,
  className,
  onClick,
  infoLabel = "View profile",
}: {
  userId: string | undefined;
  name: string;
  src?: string;
  /** Size of the avatar itself, e.g. `size-9`. */
  className?: string;
  onClick?: MouseEventHandler<HTMLButtonElement> | undefined;
  /** What `onClick` does, as the choice beside "View status". */
  infoLabel?: string;
}) {
  const group = useSelector((state: RootState) =>
    userId ? state.status.groups.find((candidate) => candidate.user._id === userId) : undefined
  );
  const [viewing, setViewing] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const hasStatus = !!group && group.statuses.length > 0;

  const label = hasStatus
    ? group.hasUnviewed
      ? `View ${name}'s status (new)`
      : `${name}'s status and info`
    : `${name}'s info`;

  return (
    <>
      <button
        type="button"
        aria-label={label}
        aria-haspopup={hasStatus ? "dialog" : undefined}
        onClick={(e) => {
          if (!hasStatus) return onClick?.(e);
          // The avatar can sit in a link (a chat in the list), which must not open as well.
          e.preventDefault();
          e.stopPropagation();
          if (group.hasUnviewed || !onClick) setViewing(true);
          else setChoosing(true);
        }}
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
      {/* React passes what happens in an overlay on to the avatar's parents: a tap would open the chat
          behind it, and holding a finger down would open that chat's menu. */}
      <span className="contents" onClick={stop} onContextMenu={stop} onTouchStart={stop}>
        <ResponsiveDialog open={choosing && hasStatus} onOpenChange={setChoosing}>
          <ResponsiveDialogContent className="max-w-xs">
            <ResponsiveDialogHeader>
              <ResponsiveDialogTitle>{name}</ResponsiveDialogTitle>
              <ResponsiveDialogDescription className="sr-only">Choose what to open</ResponsiveDialogDescription>
            </ResponsiveDialogHeader>
            <div className="flex flex-col gap-1">
              <button
                type="button"
                className={CHOICE}
                onClick={() => {
                  setChoosing(false);
                  setViewing(true);
                }}
              >
                <CircleDashed aria-hidden="true" />
                View status
              </button>
              <button
                type="button"
                className={CHOICE}
                onClick={(e) => {
                  setChoosing(false);
                  onClick?.(e);
                }}
              >
                <UserRound aria-hidden="true" />
                {infoLabel}
              </button>
            </div>
          </ResponsiveDialogContent>
        </ResponsiveDialog>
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
      </span>
    </>
  );
}
