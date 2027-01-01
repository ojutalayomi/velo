"use client";
import { ArrowLeftRight } from "lucide-react";
import { useEffect, useState } from "react";

import { useUser } from "@/app/providers/UserProvider";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { switchAccount } from "@/lib/switchAccount";
import type { TeamView } from "@/lib/team";
import { ROLE_LABELS } from "@/lib/teamRules";
import { toast } from "@/lib/toast";

/** The organizations this person can switch to, or the way back to their own account. Nothing when there are none. */
export function AccountSwitcher({ className = "" }: { className?: string }) {
  const { userdata } = useUser();
  const acting = userdata.team;
  const signedIn = Boolean(userdata._id);
  const [orgs, setOrgs] = useState<TeamView["memberOf"]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (acting || !signedIn) return;
    let alive = true;
    fetch("/api/team", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { data?: TeamView } | null) => alive && setOrgs(body?.data?.memberOf.filter((org) => org.open) ?? []))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [acting, signedIn]);

  const go = async (orgId: string | null) => {
    setBusy(true);
    try {
      await switchAccount(orgId);
    } catch (error) {
      toast.error((error as Error).message);
      setBusy(false);
    }
  };

  const row = "flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-slate-200 disabled:opacity-60 dark:hover:bg-zinc-800";
  if (acting) {
    return (
      <div className={className}>
        <button type="button" disabled={busy} onClick={() => void go(null)} className={row}>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand/15 text-brand">
            <ArrowLeftRight size={18} aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="block truncate font-medium">Switch back to @{acting.member.username}</span>
            <span className="block truncate text-xs text-gray-500 dark:text-gray-400">
              You&apos;re using {userdata.name} as {ROLE_LABELS[acting.role]}
            </span>
          </span>
        </button>
      </div>
    );
  }
  if (orgs.length === 0) return null;
  return (
    <ul aria-label="Switch account" className={className}>
      {orgs.map((org) => (
        <li key={org._id}>
          <button type="button" disabled={busy} onClick={() => void go(org._id)} className={row}>
            <Avatar className="size-9">
              <AvatarImage src={org.displayPicture} alt="" />
              <AvatarFallback>{(org.name || org.username).charAt(0).toUpperCase()}</AvatarFallback>
            </Avatar>
            <span className="min-w-0">
              <span className="block truncate font-medium">Switch to {org.name || org.username}</span>
              <span className="block truncate text-xs text-gray-500 dark:text-gray-400">{ROLE_LABELS[org.role]}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
