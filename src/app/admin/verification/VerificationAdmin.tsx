"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { BadgeMark } from "@/components/VerificationComponent";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { timeAgo } from "@/lib/adminFormat";
import { toast } from "@/lib/toast";
import { formatPeriod, formatPrice, type VerificationKind, type VerificationPackage } from "@/lib/verificationRules";

import { adminCard, AdminEmpty, adminField, AdminList, AdminLoading, adminMuted, AdminRow, Badge, Pager, Segmented } from "../ui";
import PackageForm from "./PackageForm";

type Application = {
  _id: string;
  username: string;
  name: string;
  displayPicture: string;
  packageName: string;
  kind: VerificationKind;
  /** They have the badge now and are up for the next period. */
  renewal: boolean;
  fullName: string;
  organization: string;
  reason: string;
  links: string[];
  note: string;
  createdAt: string;
};
type Renamed = {
  userId: string;
  name: string;
  username: string;
  displayPicture: string;
  approved: { name: string; username: string };
  appliedAs: string;
  at: string;
};
type Listing = {
  renamed: Renamed[];
  data: Application[];
  total: number;
  pageSize: number;
  packages: VerificationPackage[];
  refunds: { reference: string; amount: number; username: string }[];
  paymentsAvailable: boolean;
};
type Tab = "pending" | "approved" | "rejected" | "packages";

const TABS: { value: Tab; label: string }[] = [
  { value: "pending", label: "Waiting" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Refused" },
  { value: "packages", label: "Packages" },
];

export default function VerificationAdmin() {
  const [tab, setTab] = useState<Tab>("pending");
  const [page, setPage] = useState(1);
  const [listing, setListing] = useState<Listing | null>(null);
  const [editing, setEditing] = useState<VerificationPackage | "new" | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/verification?status=${tab === "packages" ? "pending" : tab}&page=${page}`);
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.message || "Failed to load");
      setListing(json);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load");
    }
  }, [tab, page]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const choose = (next: Tab) => {
    if (next === tab) return;
    setTab(next);
    setPage(1);
    setEditing(null);
    setListing(null);
  };

  const pages = listing ? Math.max(1, Math.ceil(listing.total / listing.pageSize)) : 1;

  return (
    <div className="space-y-4">
      <div className="no-scrollbar overflow-x-auto">
        <Segmented options={TABS} value={tab} onChange={choose} label="Show" />
      </div>

      {listing && listing.refunds.length > 0 && (
        <section className="rounded-2xl bg-amber-50 p-4 text-sm ring-1 ring-amber-200 dark:bg-amber-950/40 dark:ring-amber-900">
          <h2 className="font-semibold">Payments to check for a refund</h2>
          <p className={adminMuted}>
            These arrived after the approval was withdrawn, or for the wrong amount. Refund them in the Paystack dashboard.
          </p>
          <ul className="mt-2 space-y-1">
            {listing.refunds.map((r) => (
              <li key={r.reference} className="wrap-break-word">
                @{r.username} · {formatPrice(r.amount)} · <code className="text-xs">{r.reference}</code>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!listing ? (
        <AdminLoading />
      ) : tab === "packages" ? (
        <>
          {!listing.paymentsAvailable && (
            <p className={`${adminCard} p-4 text-sm`}>
              Payments aren&apos;t set up, so only free packages can be switched on. Add <code>PAYSTACK_SECRET_KEY</code> to the
              web app to sell packages.
            </p>
          )}
          {editing ? (
            <PackageForm
              key={editing === "new" ? "new" : editing._id}
              initial={editing === "new" ? null : editing}
              onCancel={() => setEditing(null)}
              onSaved={() => {
                setEditing(null);
                void load();
              }}
            />
          ) : (
            <Button size="sm" onClick={() => setEditing("new")}>
              Add a package
            </Button>
          )}
          {listing.packages.length === 0 ? (
            <AdminEmpty>No packages yet. People can apply once there is one.</AdminEmpty>
          ) : (
            <AdminList>
              {listing.packages.map((p) => (
                <AdminRow key={p._id}>
                  <div className="min-w-[12rem] flex-1">
                    <p className="flex flex-wrap items-center gap-1 font-medium">
                      {p.name}
                      <BadgeMark badge={p.badge} className="shrink-0" />
                      {p.kind === "organization" && <Badge>organization</Badge>}
                      {p.government && <Badge>government</Badge>}
                      <Badge tone={p.active ? "green" : "gray"}>{p.active ? "on" : "off"}</Badge>
                    </p>
                    <p className={adminMuted}>
                      {formatPrice(p.price)} · {formatPeriod(p.months)}
                    </p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setEditing(p)}>
                    Edit
                  </Button>
                </AdminRow>
              ))}
            </AdminList>
          )}
        </>
      ) : listing.data.length === 0 && !(tab === "pending" && listing.renamed.length > 0) ? (
        <AdminEmpty>{tab === "pending" ? "No one is waiting for a decision." : "Nothing here."}</AdminEmpty>
      ) : (
        <>
          <ul className="space-y-3">
            {tab === "pending" && listing.renamed.map((r) => <NameCard key={`${r.userId}:${r.at}`} renamed={r} onDecided={load} />)}
            {listing.data.map((a) => (
              <ApplicationCard key={a._id} application={a} waiting={tab === "pending"} onDecided={load} />
            ))}
          </ul>
          <Pager page={page} pages={pages} onPage={setPage} />
        </>
      )}
    </div>
  );
}

function ApplicationCard({
  application: a,
  waiting,
  onDecided,
}: {
  application: Application;
  waiting: boolean;
  onDecided: () => Promise<void>;
}) {
  return (
    <li className={`${adminCard} space-y-3 p-4 text-sm`}>
      <div className="flex items-start gap-3">
        <Avatar className="size-10">
          <AvatarImage src={a.displayPicture} alt="" />
          <AvatarFallback>{a.username.charAt(0).toUpperCase()}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <Link href={`/${a.username}`} className="font-medium hover:underline">
            {a.name || a.username}
          </Link>
          <p className={adminMuted}>
            @{a.username} · {timeAgo(a.createdAt)}
          </p>
        </div>
        <span className="flex flex-wrap justify-end gap-1">
          {a.renewal && <Badge>review</Badge>}
          <Badge tone="brand">{a.packageName}</Badge>
        </span>
      </div>
      <dl className="space-y-2">
        <div>
          <dt className={adminMuted}>{a.organization ? "Organization and contact" : "Full name"}</dt>
          <dd>{a.organization ? `${a.organization}, ${a.fullName}` : a.fullName}</dd>
        </div>
        <div>
          <dt className={adminMuted}>Reason</dt>
          <dd className="whitespace-pre-wrap wrap-break-word">{a.reason}</dd>
        </div>
        <div>
          <dt className={adminMuted}>Links</dt>
          {a.links.map((link) => (
            <dd key={link} className="truncate">
              <a href={link} target="_blank" rel="noopener noreferrer nofollow" className="text-brand hover:underline">
                {link}
              </a>
            </dd>
          ))}
        </div>
        {a.note && (
          <div>
            <dt className={adminMuted}>Note</dt>
            <dd className="whitespace-pre-wrap wrap-break-word">{a.note}</dd>
          </div>
        )}
      </dl>
      {waiting && (
        <Decision
          username={a.username}
          target={{ id: a._id, seen: { name: a.name, username: a.username } }}
          warning={`Refuse @${a.username}? They'll be emailed and can apply again in 7 days.`}
          onDecided={onDecided}
        />
      )}
    </li>
  );
}

/** A verified person who changed their name: the badge is hidden until this is decided. */
function NameCard({ renamed: r, onDecided }: { renamed: Renamed; onDecided: () => Promise<void> }) {
  return (
    <li className={`${adminCard} space-y-3 p-4 text-sm`}>
      <div className="flex items-start gap-3">
        <Avatar className="size-10">
          <AvatarImage src={r.displayPicture} alt="" />
          <AvatarFallback>{r.username.charAt(0).toUpperCase()}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <Link href={`/${r.username}`} className="font-medium wrap-break-word hover:underline">
            {r.name || r.username}
          </Link>
          <p className={adminMuted}>
            @{r.username} · {timeAgo(r.at)}
          </p>
        </div>
        <Badge tone="brand">New name</Badge>
      </div>
      <dl className="space-y-2">
        <div>
          <dt className={adminMuted}>Approved name</dt>
          <dd className="wrap-break-word">
            {r.approved.name} (@{r.approved.username})
          </dd>
        </div>
        {r.appliedAs && (
          <div>
            <dt className={adminMuted}>Applied as</dt>
            <dd className="wrap-break-word">{r.appliedAs}</dd>
          </div>
        )}
      </dl>
      <Decision
        username={r.username}
        target={{ nameOf: r.userId, seen: { name: r.name, username: r.username } }}
        warning={`Refuse the new name of @${r.username}? Their badge stays hidden until they change back or choose another name.`}
        onDecided={onDecided}
      />
    </li>
  );
}

/** Note, Approve and Refuse. `seen` goes along so only the name on this screen can be approved. */
function Decision({
  username,
  target,
  warning,
  onDecided,
}: {
  username: string;
  target: Record<string, unknown>;
  warning: string;
  onDecided: () => Promise<void>;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const decide = async (approve: boolean) => {
    if (!approve && !confirm(warning)) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/verification", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...target, approve, note }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) toast.error(json?.message || "Action failed");
      else toast.success(approve ? "Approved" : "Refused");
      await onDecided();
    } catch {
      toast.error("Action failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        aria-label={`Note to @${username}`}
        className={`${adminField} min-w-[12rem] flex-1`}
        placeholder="Note (sent if you refuse)"
        maxLength={500}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <Button size="sm" disabled={busy} onClick={() => decide(true)}>
        Approve
      </Button>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => decide(false)}>
        Refuse
      </Button>
    </div>
  );
}
