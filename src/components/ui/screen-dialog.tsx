"use client";

import * as React from "react";
import { useMediaQuery } from "usehooks-ts";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  FullscreenSheet,
  FullscreenSheetContent,
  FullscreenSheetTitle,
} from "@/components/ui/fullscreen-sheet";
import { MOBILE_QUERY } from "@/components/ui/responsive-dialog";
import { cn } from "@/lib/utils";

/**
 * A whole screen of its own (composing a chat, adding a status): a full-screen sheet on phones and
 * a centred dialog, sized by `className`, on larger screens. Unlike `ResponsiveDialog` it adds no
 * header or padding: the children lay out the screen themselves, usually as a column that fills the
 * height (`flex min-h-0 flex-1 flex-col`), and leave the phone's safe areas to their own bars.
 *
 * `title` names the screen for screen readers; draw a visible one in the children if wanted.
 */
export function ScreenDialog({
  open,
  onOpenChange,
  title,
  className,
  dark = false,
  backToClose,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Size of the dialog on larger screens. */
  className?: string;
  /**
   * A black canvas in either theme, for screens of photos and colour (the status composer): the
   * `dark` class makes everything inside, buttons and players included, pick its dark look.
   */
  dark?: boolean;
  /** `false` when the screen has its own address, so Back already closes it. */
  backToClose?: boolean;
  children: React.ReactNode;
}) {
  const isMobile = useMediaQuery(MOBILE_QUERY);
  if (isMobile) {
    return (
      <FullscreenSheet open={open} onOpenChange={onOpenChange} backToClose={backToClose}>
        <FullscreenSheetContent className={dark ? "dark" : "bg-background text-foreground"}>
          <FullscreenSheetTitle className="sr-only">{title}</FullscreenSheetTitle>
          {children}
        </FullscreenSheetContent>
      </FullscreenSheet>
    );
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} backToClose={backToClose}>
      <DialogContent
        closeBtn={false}
        className={cn(
          "flex h-[min(40rem,85vh)] max-w-md flex-col gap-0 overflow-hidden rounded-2xl p-0",
          dark && "dark border-white/10 bg-zinc-950 text-white",
          className
        )}
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  );
}
ScreenDialog.displayName = "ScreenDialog";
