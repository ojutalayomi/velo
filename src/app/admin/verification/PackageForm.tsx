"use client";
import { useState, type FormEvent } from "react";

import { Switch } from "@/components/settings/SettingsUI";
import { BadgeMark } from "@/components/VerificationComponent";
import { Button } from "@/components/ui/button";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { BADGE_COLORS, BADGE_ICONS, badgeId, DEFAULT_BADGE, readBadge, type BadgeColor, type BadgeIcon } from "@/lib/verificationBadges";
import { formatPeriod, parsePackage, PERIOD_MONTHS, type VerificationPackage } from "@/lib/verificationRules";

import { adminField, adminForm, adminMuted } from "../ui";

/** Add or change a package. The price is typed in naira and kept in kobo. */
export default function PackageForm({
  initial,
  onSaved,
  onCancel,
}: {
  initial: VerificationPackage | null;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [kind, setKind] = useState(initial?.kind ?? "individual");
  const [naira, setNaira] = useState(initial ? String(initial.price / 100) : "");
  const [months, setMonths] = useState(initial?.months ? String(initial.months) : initial ? "" : "1");
  const [badge, setBadge] = useState(initial?.badge ?? DEFAULT_BADGE);
  const [government, setGovernment] = useState(initial?.government ?? false);
  const [active, setActive] = useState(initial?.active ?? true);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parsePackage({
      name,
      description,
      kind,
      price: naira.trim() === "" ? NaN : Math.round(Number(naira) * 100),
      months: months ? Number(months) : null,
      active,
      badge,
      government,
    });
    if (!parsed.ok) return setProblem(parsed.message);
    setProblem(null);
    setBusy(true);
    try {
      const res = await fetch("/api/admin/verification", {
        method: initial ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: initial?._id, package: parsed.value }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) return setProblem(json?.message || "Could not save the package");
      toast.success("Package saved");
      onSaved();
    } catch {
      setProblem("Could not save the package");
    } finally {
      setBusy(false);
    }
  };

  const { icon, color } = readBadge(badge) ?? readBadge(DEFAULT_BADGE)!;

  return (
    <form onSubmit={save} className={adminForm} aria-label={initial ? "Edit package" : "New package"}>
      <label className="block text-sm font-medium">
        Name
        <input className={`${adminField} mt-1`} value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="block text-sm font-medium">
        Description
        <textarea className={`${adminField} mt-1`} rows={2} value={description} maxLength={300} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-sm font-medium">
          For
          <select className={`${adminField} mt-1`} value={kind} disabled={initial !== null} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="individual">Individuals</option>
            <option value="organization">Organizations</option>
          </select>
        </label>
        <label className="block text-sm font-medium">
          Price in naira (0 = free)
          <input className={`${adminField} mt-1`} type="number" inputMode="decimal" min={0} step="0.01" value={naira} required onChange={(e) => setNaira(e.target.value)} />
        </label>
        <label className="block text-sm font-medium">
          Lasts
          <select className={`${adminField} mt-1`} value={months} onChange={(e) => setMonths(e.target.value)}>
            {PERIOD_MONTHS.map((m) => (
              <option key={m} value={m}>
                {formatPeriod(m)}
              </option>
            ))}
            <option value="">No end (free only)</option>
          </select>
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Choices
          legend="Badge"
          options={(Object.keys(BADGE_ICONS) as BadgeIcon[]).map((key) => ({ label: BADGE_ICONS[key].label, badge: badgeId(key, color) }))}
          value={badge}
          onChange={setBadge}
        />
        <Choices
          legend="Badge colour"
          options={(Object.keys(BADGE_COLORS) as BadgeColor[]).map((key) => ({ label: BADGE_COLORS[key].label, badge: badgeId(icon, key) }))}
          value={badge}
          onChange={setBadge}
        />
      </div>
      <div className="flex items-center gap-3 text-sm">
        <Switch checked={government} onChange={() => setGovernment((on) => !on)} label="Government" />
        <span>
          Government
          <span className={`block text-xs ${adminMuted}`}>
            Shows a government label on the profile. Each new period needs a new application and your approval.
          </span>
        </span>
      </div>
      <div className="flex items-center gap-3 text-sm">
        <Switch checked={active} onChange={() => setActive((on) => !on)} label="Open for applications" />
        <span>Open for applications</span>
      </div>
      {initial && (
        <p className={`text-xs ${adminMuted}`}>
          A new price applies to the next payment. People on automatic renewal are never charged more than they agreed to: if the
          price goes up or the length changes, their renewal is turned off and they&apos;re told.
        </p>
      )}
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy}>
          Save
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** A row of badges to pick one from. */
function Choices({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string;
  options: { label: string; badge: string }[];
  value: string;
  onChange: (badge: string) => void;
}) {
  return (
    <div role="radiogroup" aria-label={legend}>
      <p className="text-sm font-medium">{legend}</p>
      <div className="mt-1 flex flex-wrap gap-2">
        {options.map((option) => (
          <button
            key={option.badge}
            type="button"
            role="radio"
            aria-checked={option.badge === value}
            aria-label={option.label}
            title={option.label}
            onClick={() => onChange(option.badge)}
            className={cn(
              "flex size-10 cursor-pointer items-center justify-center rounded-xl border dark:border-zinc-800",
              option.badge === value && "border-brand ring-1 ring-brand dark:border-brand"
            )}
          >
            <BadgeMark badge={option.badge} className="size-5" />
          </button>
        ))}
      </div>
    </div>
  );
}
