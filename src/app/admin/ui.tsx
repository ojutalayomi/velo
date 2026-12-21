import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Shared look for the admin screens: soft cards, one header, readable in light and dark. */

export const adminCard =
  "rounded-2xl bg-white ring-1 ring-black/5 dark:bg-zinc-900 dark:ring-white/10";

export const adminMuted = "text-gray-500 dark:text-gray-400";

/** A form panel. */
export const adminForm = cn(adminCard, "space-y-3 p-4");

export const adminField =
  "w-full rounded-lg border border-black/10 bg-transparent px-3 py-2 text-sm outline-hidden transition-colors placeholder:text-gray-400 focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/30 dark:border-white/15";

/** Page frame: title, one line of context, then the content. Leaves room for the phone bottom bar. */
export function AdminPage({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 pb-28 md:pb-8">
      <header>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {description && <p className={cn("mt-1 text-sm", adminMuted)}>{description}</p>}
      </header>
      {children}
    </div>
  );
}

export function AdminList({ children }: { children: ReactNode }) {
  return (
    <ul
      className={cn(
        adminCard,
        "divide-y divide-black/5 overflow-hidden text-sm dark:divide-white/10"
      )}
    >
      {children}
    </ul>
  );
}

export function AdminRow({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <li className={cn("flex flex-wrap items-center gap-3 px-4 py-3", className)}>{children}</li>;
}

export function AdminEmpty({ children }: { children: ReactNode }) {
  return <p className={cn(adminCard, "px-4 py-10 text-center text-sm", adminMuted)}>{children}</p>;
}

export function AdminLoading() {
  return (
    <div role="status" aria-label="Loading" className="flex justify-center py-12">
      <Loader2 className="size-6 animate-spin text-gray-400" />
    </div>
  );
}

const TONES = {
  gray: "bg-black/5 text-gray-700 dark:bg-white/10 dark:text-gray-300",
  brand: "bg-brand/10 text-brand",
  green: "bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300",
  red: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300",
  amber: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
} as const;

export function Badge({
  tone = "gray",
  children,
}: {
  tone?: keyof typeof TONES;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "ml-2 inline-flex items-center rounded-full px-2 py-0.5 align-middle text-xs font-medium",
        TONES[tone]
      )}
    >
      {children}
    </span>
  );
}

export function Pager({
  page,
  pages,
  onPage,
}: {
  page: number;
  pages: number;
  onPage: (page: number) => void;
}) {
  return (
    // Not a <nav>: styles/style.css gives every nav element a sticky position and an outline.
    <div role="navigation" aria-label="Pages" className="flex items-center justify-between text-sm">
      <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <span className={adminMuted}>
        Page {page} of {pages}
      </span>
      <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </div>
  );
}

/** A row of choices where one is active (the reports status filter). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-full bg-black/5 p-1 dark:bg-white/10">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded-full px-4 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand",
            o.value === value
              ? "bg-white text-gray-900 shadow-xs dark:bg-zinc-700 dark:text-white"
              : "text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
