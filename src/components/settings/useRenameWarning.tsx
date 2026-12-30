"use client";
import { useRef, useState } from "react";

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
import { accountNames, sameNames } from "@/lib/verificationRules";

type Account = { verified?: boolean; name?: string; firstname?: string; lastname?: string; username?: string };

/**
 * A verified person who saves a new name loses the badge until it is approved, so they are asked
 * first. `confirmRename` answers true when saving may go on. Render `renameWarning` outside the form.
 */
export function useRenameWarning(account: Account | null | undefined) {
  const [open, setOpen] = useState(false);
  const answer = useRef<((go: boolean) => void) | null>(null);

  const finish = (go: boolean) => {
    answer.current?.(go);
    answer.current = null;
    setOpen(false);
  };

  const confirmRename = async (next: { name: string; username: string }): Promise<boolean> => {
    if (!account?.verified || sameNames(accountNames(account), next)) return true;
    setOpen(true);
    return new Promise((resolve) => {
      answer.current = resolve;
    });
  };

  const renameWarning = (
    <AlertDialog open={open} onOpenChange={(next) => !next && finish(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Change your name?</AlertDialogTitle>
          <AlertDialogDescription>
            Your verified badge will be hidden until we approve the new name. If you change back, it returns at once.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep my name</AlertDialogCancel>
          <AlertDialogAction onClick={() => finish(true)}>Change it</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { confirmRename, renameWarning };
}
