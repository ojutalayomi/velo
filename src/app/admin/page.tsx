import { AlertTriangle, ArrowUpRight, BadgeCheck, EyeOff, Megaphone, ScrollText, UserX, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { describeAction, timeAgo } from "@/lib/adminFormat";
import { getAdminOverview, getAllowEmailChange, getSiteReadOnly } from "@/lib/adminStats";
import { getPostLimits } from "@/lib/postLimitsState";

import EmailChangeToggle from "./EmailChangeToggle";
import PostLimitsSetting from "./PostLimitsSetting";
import ReadOnlyToggle from "./ReadOnlyToggle";

export const metadata: Metadata = {
  title: "Admin · Overview",
  description: "What needs attention.",
  robots: { index: false, follow: false },
};

const fmt = (n: number) => n.toLocaleString("en");

export default async function AdminOverviewPage() {
  const [o, site, allowEmailChange, postLimits] = await Promise.all([
    getAdminOverview(),
    getSiteReadOnly(),
    getAllowEmailChange(),
    getPostLimits(),
  ]);

  const cards = [
    {
      href: "/admin/reports",
      label: "Open reports",
      value: o.openReports,
      icon: AlertTriangle,
      hint: o.openReports ? "Waiting for review" : "All clear",
      attention: o.openReports > 0,
    },
    {
      href: "/admin/verification",
      label: "Verification requests",
      value: o.verificationRequests,
      icon: BadgeCheck,
      hint: o.verificationRequests ? "Waiting for review" : "All clear",
      attention: o.verificationRequests > 0,
    },
    { href: "/admin/users", label: "Users", value: o.totalUsers, icon: Users, hint: "Registered accounts" },
    {
      href: "/admin/users",
      label: "Suspended",
      value: o.suspendedUsers,
      icon: UserX,
      hint: "Accounts that can't sign in",
    },
    {
      href: "/admin/announcements",
      label: "Live announcements",
      value: o.liveAnnouncements,
      icon: Megaphone,
      hint: "Shown to everyone",
    },
    {
      href: "/admin/trends",
      label: "Hidden trends",
      value: o.hiddenTrends,
      icon: EyeOff,
      hint: "Kept off the trends list",
    },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-8 p-4 pb-28 md:pb-8">
      <header>
        <h1 className="text-2xl font-bold tracking-tight">Overview</h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">What needs attention right now.</p>
      </header>

      <ReadOnlyToggle initialOn={site.on} initialMessage={site.message} />

      <EmailChangeToggle initialAllowed={allowEmailChange} />

      <PostLimitsSetting initialLimits={postLimits} />

      <section aria-label="Key numbers" className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {cards.map(({ href, label, value, icon: Icon, hint, attention }) => (
          <Link
            key={label}
            href={href}
            className={`group rounded-2xl p-4 ring-1 transition-colors hover:bg-black/[0.03] focus-visible:outline-2 focus-visible:outline-brand dark:hover:bg-white/5 ${
              attention
                ? "bg-amber-50 ring-amber-200 dark:bg-amber-950/40 dark:ring-amber-900"
                : "bg-white ring-black/5 dark:bg-zinc-900 dark:ring-white/10"
            }`}
          >
            <div className="flex items-center justify-between text-gray-500 dark:text-gray-400">
              <Icon className={`size-5 ${attention ? "text-amber-600 dark:text-amber-400" : ""}`} />
              <ArrowUpRight className="size-4 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
            </div>
            <p className="mt-3 text-3xl font-bold tabular-nums tracking-tight">{fmt(value)}</p>
            <p className="mt-0.5 text-sm font-medium">{label}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">{hint}</p>
          </Link>
        ))}
      </section>

      <section aria-labelledby="recent-heading">
        <div className="mb-2 flex items-center justify-between">
          <h2 id="recent-heading" className="flex items-center gap-2 text-sm font-semibold">
            <ScrollText className="size-4 text-gray-500" /> Recent admin activity
          </h2>
          <Link href="/admin/audit" className="text-xs font-medium text-brand hover:underline">
            Full audit log
          </Link>
        </div>
        {o.recentActions.length === 0 ? (
          <p className="rounded-2xl bg-white p-6 text-center text-sm text-gray-500 ring-1 ring-black/5 dark:bg-zinc-900 dark:text-gray-400 dark:ring-white/10">
            Nothing has been done yet.
          </p>
        ) : (
          <ul className="divide-y divide-black/5 overflow-hidden rounded-2xl bg-white text-sm ring-1 ring-black/5 dark:divide-white/10 dark:bg-zinc-900 dark:ring-white/10">
            {o.recentActions.map((a, i) => (
              <li key={`${a.time}-${i}`} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="font-medium">{describeAction(a.action)}</p>
                  <p className="truncate font-mono text-xs text-gray-500 dark:text-gray-400">
                    {a.targetId}
                  </p>
                </div>
                <time dateTime={a.time} className="shrink-0 text-xs text-gray-500 dark:text-gray-400">
                  {timeAgo(a.time)}
                </time>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
