"use client";
import Link from "next/link";
import React, { useEffect, useState } from "react";

import { useUser } from "@/app/providers/UserProvider";
import { AffiliateRow } from "@/components/AffiliateRow";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import { ago } from "@/lib/sessionDisplay";
import { switchAccount } from "@/lib/switchAccount";
import type { TeamView } from "@/lib/team";
import { describeTeamAction, MAX_TEAM, mayManageTeam, ROLE_LABELS, TEAM_ROLES, type TeamRole } from "@/lib/teamRules";
import { toast } from "@/lib/toast";

const CARD = "rounded-2xl border bg-white dark:border-zinc-800 dark:bg-zinc-950";
const LIST = `${CARD} divide-y dark:divide-zinc-800`;
const MUTED = "text-sm text-gray-500 dark:text-gray-400";
const SELECT =
  "h-9 shrink-0 rounded-lg border border-gray-200 bg-white px-2 text-sm disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-gray-100";

async function call(method = "GET", body?: unknown): Promise<TeamView> {
  const res = await fetch("/api/team", {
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

function RoleSelect({ label, value, roles, disabled, onChange }: {
  label: string;
  value: TeamRole;
  roles: readonly TeamRole[];
  disabled?: boolean;
  onChange: (role: TeamRole) => void;
}) {
  return (
    <select aria-label={label} className={SELECT} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as TeamRole)}>
      {roles.map((role) => (
        <option key={role} value={role}>
          {ROLE_LABELS[role]}
        </option>
      ))}
    </select>
  );
}

export default function TeamPage() {
  const { userdata } = useUser();
  const [data, setData] = useState<TeamView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [role, setRole] = useState<TeamRole>("editor");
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
    if (username.trim() && (await run("POST", { username, role }, "Invitation sent"))) setUsername("");
  };

  const open = async (orgId: string) => {
    setBusy(true);
    try {
      await switchAccount(orgId);
    } catch (e) {
      toast.error(messageOf(e));
      setBusy(false);
    }
  };

  const push = usePushNotifications();
  const setNotify = async (org: TeamView["memberOf"][number]) => {
    const on = !org.notify;
    // Asked for first, while the browser still counts this as the person's own tap.
    const ready = !on || push.subscribed || (await push.subscribe());
    const name = org.name || org.username;
    const done = !on ? `Notifications from ${name} are off` : ready ? `You'll get notifications from ${name}` : "Turned on, but not for this device";
    if ((await run("PATCH", { orgId: org._id, notify: on }, done)) && !ready) {
      toast.error("Push notifications are off on this device. Turn them on in Settings > Notifications.");
    }
  };

  const team = data?.team;
  const manages = team ? mayManageTeam(team.you) : false;
  const isOwner = team?.you === "owner";

  return (
    <div className="max-h-screen w-full overflow-auto">
      <SettingsHeader title="Team" backTo="/general" />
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
        ) : team ? (
          <>
            <section className="space-y-3">
              <div className="px-1">
                <h2 className="font-semibold">People who run this account</h2>
                <p className={MUTED}>
                  {manages
                    ? `They sign in as themselves and switch to this account, so you never share the password. Up to ${MAX_TEAM} people.`
                    : "Only the owner and admins can change this list."}
                </p>
              </div>
              {manages && (
                <form onSubmit={invite} className="flex flex-wrap gap-2">
                  <Input
                    aria-label="Username to invite"
                    placeholder="@username"
                    autoCapitalize="none"
                    maxLength={21}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="min-w-40 flex-1"
                  />
                  {isOwner && <RoleSelect label="Role" value={role} roles={TEAM_ROLES} onChange={setRole} />}
                  <Button type="submit" disabled={busy || !username.trim()}>
                    Invite
                  </Button>
                </form>
              )}
              {team.people.length > 0 ? (
                <ul className={LIST}>
                  {team.people.map((p) => (
                    <AffiliateRow
                      key={p._id}
                      person={p}
                      note={[isOwner ? "" : ROLE_LABELS[p.role], p.status === "invited" ? "Invited" : ""].filter(Boolean).join(" · ") || undefined}
                    >
                      {isOwner && (
                        <RoleSelect
                          label={`Role of @${p.username}`}
                          value={p.role}
                          roles={TEAM_ROLES}
                          disabled={busy}
                          onChange={(next) => void run("PATCH", { userId: p._id, role: next }, `@${p.username} is now ${ROLE_LABELS[next]}`)}
                        />
                      )}
                      {p.canManage && (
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
                                  text: "They are signed out of this account right away. Their own account stays as it is.",
                                  button: "Remove",
                                })
                          }
                        >
                          {p.status === "invited" ? "Take back" : "Remove"}
                        </Button>
                      )}
                    </AffiliateRow>
                  ))}
                </ul>
              ) : (
                <p className={`${CARD} p-6 text-center ${MUTED}`}>Nobody else runs this account yet.</p>
              )}
            </section>

            <section className="space-y-3">
              <h2 className="px-1 font-semibold">What each role can do</h2>
              <ul className={`${LIST} text-sm`}>
                <li className="p-4">
                  <b>Admin:</b> post, chat, edit the profile and manage editors.
                </li>
                <li className="p-4">
                  <b>Editor:</b> post, comment and see analytics{team.editorsReadChats ? ", and use chats and calls" : ", but not open chats"}.
                </li>
                <li className="p-4">
                  <b>Owner only:</b> the password, name, email, privacy, verification, payments and deleting the account.
                </li>
                {manages && (
                  <li className="flex items-center justify-between gap-4 p-4">
                    <span>
                      <span className="block font-medium">Editors can use chats</span>
                      <span className={MUTED}>Read and send messages, and make calls. Admins always can.</span>
                    </span>
                    <Switch
                      label="Editors can use chats"
                      checked={team.editorsReadChats}
                      disabled={busy}
                      onChange={() =>
                        void run(
                          "PATCH",
                          { editorsReadChats: !team.editorsReadChats },
                          team.editorsReadChats ? "Editors can no longer open chats" : "Editors can use chats"
                        )
                      }
                    />
                  </li>
                )}
              </ul>
            </section>

            <section className="space-y-3">
              <div className="px-1">
                <h2 className="font-semibold">Activity</h2>
                <p className={MUTED}>What the team did in the last 90 days. Only the team sees this.</p>
              </div>
              {team.activity.length > 0 ? (
                <ul className={`${LIST} text-sm`}>
                  {team.activity.map((a) => {
                    const text = describeTeamAction(a.action, a.count, a.target);
                    return (
                      <li key={a.id} className="flex items-baseline justify-between gap-3 px-4 py-3">
                        <span className="min-w-0 wrap-break-word">
                          <b>{a.who ? `@${a.who.username}` : "The owner"}</b>{" "}
                          {a.postId ? (
                            <Link href={`/${userdata.username}/posts/${a.postId}`} className="hover:underline">
                              {text}
                            </Link>
                          ) : (
                            text
                          )}
                        </span>
                        <time dateTime={a.at} className="shrink-0 text-xs text-gray-500 dark:text-gray-400">
                          {ago(a.at)}
                        </time>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className={`${CARD} p-6 text-center ${MUTED}`}>Nothing yet.</p>
              )}
            </section>
          </>
        ) : (
          <>
            {data.invitations.length > 0 && (
              <section className="space-y-3">
                <div className="px-1">
                  <h2 className="font-semibold">Invitations</h2>
                  <p className={MUTED}>Accept to help run the organization&apos;s account. You keep your own account and password.</p>
                </div>
                <ul className={LIST}>
                  {data.invitations.map((org) => (
                    <AffiliateRow key={org._id} person={org} note={ROLE_LABELS[org.role]}>
                      <Button size="sm" disabled={busy} onClick={() => void run("PATCH", { orgId: org._id, accept: true }, "You're in the team")}>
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
            {data.memberOf.length > 0 && (
              <section className="space-y-3">
                <div className="px-1">
                  <h2 className="font-semibold">Accounts you help run</h2>
                  {data.memberOf.some((org) => !org.open) && (
                    <p className={MUTED}>An organization can only be opened while it is verified.</p>
                  )}
                </div>
                <ul className={LIST}>
                  {data.memberOf.map((org) => (
                    <AffiliateRow key={org._id} person={org} note={org.open ? ROLE_LABELS[org.role] : `${ROLE_LABELS[org.role]} · Not verified right now`}>
                      {org.open && (
                        <Button size="sm" disabled={busy} onClick={() => void open(org._id)}>
                          Switch
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          setEnding({
                            body: { orgId: org._id },
                            title: `Leave the team of ${org.name || org.username}?`,
                            text: "You can no longer open its account. They would have to invite you again.",
                            button: "Leave",
                          })
                        }
                      >
                        Leave
                      </Button>
                    </AffiliateRow>
                  ))}
                </ul>
                <ul className={`${LIST} text-sm`} aria-label="Notifications">
                  {data.memberOf.map((org) => (
                    <li key={org._id} className="flex items-center justify-between gap-4 p-4">
                      <span className="min-w-0">
                        <span className="block font-medium wrap-break-word">Notifications from {org.name || org.username}</span>
                        <span className={MUTED}>On your own devices, also while you use your own account.</span>
                      </span>
                      <Switch
                        label={`Notifications from ${org.name || org.username}`}
                        checked={org.notify}
                        disabled={busy || push.busy}
                        onChange={() => void setNotify(org)}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {data.invitations.length === 0 && data.memberOf.length === 0 && (
              <p className={`${CARD} p-6 text-center ${MUTED}`}>
                Teams are for verified organizations. When one invites you to help run its account, the invitation appears here.
              </p>
            )}
          </>
        )}
      </main>

      <AlertDialog open={ending !== null} onOpenChange={(next) => !next && setEnding(null)}>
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
