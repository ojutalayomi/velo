"use client";
import React, { useEffect, useState } from "react";

import { AffiliateRow } from "@/components/AffiliateRow";
import { SettingsHeader } from "@/components/settings/SettingsUI";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { MyAffiliation } from "@/lib/affiliations";
import { toast } from "@/lib/toast";

const CARD = "rounded-2xl border bg-white dark:border-zinc-800 dark:bg-zinc-950";
const LIST = `${CARD} divide-y dark:divide-zinc-800`;
const MUTED = "text-sm text-gray-500 dark:text-gray-400";

async function call(method = "GET", body?: unknown): Promise<MyAffiliation> {
  const res = await fetch("/api/affiliation", {
    method,
    cache: "no-store",
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.message || "Something went wrong. Try again.");
  return json.data;
}
const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Try again.");

type Ending = { body: { userId: string } | { orgId: string }; title: string; text: string; button: string };

export default function AffiliationPage() {
  const [data, setData] = useState<MyAffiliation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [ending, setEnding] = useState<Ending | null>(null);

  useEffect(() => {
    let alive = true;
    call()
      .then((next) => alive && setData(next))
      .catch((e) => alive && setError(messageOf(e)));
    return () => {
      alive = false;
    };
  }, []);

  const run = async (method: string, body: unknown, done: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      setData(await call(method, body));
      toast.success(done);
      return true;
    } catch (e) {
      toast.error(messageOf(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const invite = async (event: React.FormEvent) => {
    event.preventDefault();
    if (username.trim() && (await run("POST", { username }, "Invitation sent"))) setUsername("");
  };

  return (
    <div className="max-h-screen w-full overflow-auto">
      <SettingsHeader title="Affiliation" backTo="/general" />
      <main className="mx-auto mb-20 max-w-2xl space-y-6 p-4 tablets:mb-6">
        {error ? (
          <div role="alert" className={`${CARD} p-4 text-sm`}>
            {error}
          </div>
        ) : !data ? (
          <div className="space-y-3" aria-busy="true">
            <Skeleton className="h-24 w-full rounded-2xl" />
            <Skeleton className="h-24 w-full rounded-2xl" />
          </div>
        ) : (
          <>
            {data.organization && (
              <section className="space-y-3">
                <div className="px-1">
                  <h2 className="font-semibold">Your people</h2>
                  <p className={MUTED}>
                    Invite people who belong to your organization. Once they accept, your profile lists them and theirs links to
                    you. It doesn&apos;t give them a verified badge.
                  </p>
                </div>
                <form onSubmit={invite} className="flex gap-2">
                  <Input
                    aria-label="Username to invite"
                    placeholder="@username"
                    autoCapitalize="none"
                    maxLength={21}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                  />
                  <Button type="submit" disabled={busy || !username.trim()}>
                    Invite
                  </Button>
                </form>
                {data.people.length > 0 && (
                  <ul className={LIST}>
                    {data.people.map((p) => (
                      <AffiliateRow key={p._id} person={p} note={p.status === "invited" ? "Invited" : undefined}>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() =>
                            p.status === "invited"
                              ? void run("DELETE", { userId: p._id }, "Invitation taken back")
                              : setEnding({
                                  body: { userId: p._id },
                                  title: `Remove @${p.username}?`,
                                  text: "Your profile will no longer list them, and theirs will no longer link to you.",
                                  button: "Remove",
                                })
                          }
                        >
                          {p.status === "invited" ? "Take back" : "Remove"}
                        </Button>
                      </AffiliateRow>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {data.invitations.length > 0 && (
              <section className="space-y-3">
                <div className="px-1">
                  <h2 className="font-semibold">Invitations</h2>
                  <p className={MUTED}>Only accept if you really belong to the organization. Your profile will say so.</p>
                </div>
                <ul className={LIST}>
                  {data.invitations.map((org) => (
                    <AffiliateRow key={org._id} person={org}>
                      <Button size="sm" disabled={busy} onClick={() => void run("PATCH", { orgId: org._id, accept: true }, "It's on your profile now")}>
                        Accept
                      </Button>
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => void run("PATCH", { orgId: org._id, accept: false }, "Declined")}>
                        Decline
                      </Button>
                    </AffiliateRow>
                  ))}
                </ul>
              </section>
            )}

            {data.belongsTo ? (
              <section className="space-y-3">
                <div className="px-1">
                  <h2 className="font-semibold">You belong to</h2>
                  {!data.belongsTo.shown && (
                    <p className={MUTED}>This organization isn&apos;t verified right now, so your profile doesn&apos;t show it.</p>
                  )}
                </div>
                <ul className={LIST}>
                  <AffiliateRow person={data.belongsTo}>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        setEnding({
                          body: { orgId: data.belongsTo!._id },
                          title: `Leave ${data.belongsTo!.name}?`,
                          text: "Your profile will no longer show it. They would have to invite you again.",
                          button: "Leave",
                        })
                      }
                    >
                      Leave
                    </Button>
                  </AffiliateRow>
                </ul>
              </section>
            ) : (
              !data.organization &&
              data.invitations.length === 0 && (
                <p className={`${CARD} p-6 text-center ${MUTED}`}>
                  You don&apos;t belong to an organization. When a verified one invites you, the invitation appears here.
                </p>
              )
            )}
          </>
        )}
      </main>

      <AlertDialog open={ending !== null} onOpenChange={(open) => !open && setEnding(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{ending?.title}</AlertDialogTitle>
            <AlertDialogDescription>{ending?.text}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => ending && void run("DELETE", ending.body, "Done")}>{ending?.button}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
