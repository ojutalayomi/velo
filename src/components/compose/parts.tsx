"use client";

import { ArrowLeft, Check, Search, X } from "lucide-react";
import * as React from "react";

import { Statuser } from "@/components/VerificationComponent";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** What a row needs to show someone; search results and recent chats both fit. */
export type PersonLike = {
  _id?: unknown;
  name?: string;
  firstname?: string;
  lastname?: string;
  username?: string;
  displayPicture?: string;
  verified?: boolean;
};

export const personName = (p: PersonLike) =>
  p.name?.trim() ||
  [p.firstname, p.lastname].filter(Boolean).join(" ").trim() ||
  p.username ||
  "OyaGist user";

export const personInitials = (p: PersonLike) => personName(p).slice(0, 2);

/**
 * One person in a list. With `selected` it is a checkbox row (adding people to a group); without
 * it, a plain button that picks the person.
 */
export function PersonRow({
  person,
  onSelect,
  selected,
  subtitle,
  disabled,
}: {
  person: PersonLike;
  onSelect: () => void;
  selected?: boolean;
  /** Shown instead of "@username". */
  subtitle?: string;
  disabled?: boolean;
}) {
  const selectable = selected !== undefined;
  const handle = subtitle ?? (person.username ? `@${person.username}` : "");
  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={disabled}
      role={selectable ? "checkbox" : undefined}
      aria-checked={selectable ? selected : undefined}
      className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/60 active:bg-muted disabled:pointer-events-none disabled:opacity-60"
    >
      <Avatar className="size-11 shrink-0">
        <AvatarImage src={person.displayPicture || ""} alt="" />
        <AvatarFallback className="capitalize">{personInitials(person)}</AvatarFallback>
      </Avatar>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1">
          <span className="truncate font-semibold text-foreground">{personName(person)}</span>
          {person.verified ? <Statuser userId={person._id ? String(person._id) : undefined} className="size-4 shrink-0" /> : null}
        </span>
        {handle && <span className="block truncate text-sm text-muted-foreground">{handle}</span>}
      </span>
      {selectable && (
        <span
          aria-hidden
          className={cn(
            "flex size-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
            selected ? "border-brand bg-brand text-white" : "border-muted-foreground/40"
          )}
        >
          {selected && <Check className="size-4" strokeWidth={3} />}
        </span>
      )}
    </button>
  );
}
PersonRow.displayName = "PersonRow";

export function PersonRowSkeleton() {
  return (
    <div className="flex items-center gap-3 px-4 py-2.5" aria-hidden>
      <Skeleton className="size-11 shrink-0 rounded-full" />
      <div className="flex-1 space-y-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-3 w-20" />
      </div>
    </div>
  );
}
PersonRowSkeleton.displayName = "PersonRowSkeleton";

/** The top bar: back, a title with an optional line under it, and an optional action on the right. */
export function PanelHeader({
  title,
  subtitle,
  onBack,
  backLabel = "Back",
  action,
}: {
  title: string;
  subtitle?: string;
  onBack: () => void;
  backLabel?: string;
  action?: React.ReactNode;
}) {
  return (
    <header className="flex shrink-0 items-center gap-2 border-b px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:pt-2 dark:border-zinc-800">
      <button
        type="button"
        onClick={onBack}
        aria-label={backLabel}
        className="flex size-10 shrink-0 items-center justify-center rounded-full text-foreground transition-colors hover:bg-muted active:bg-muted/80"
      >
        <ArrowLeft className="size-5" />
      </button>
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-base font-semibold leading-tight text-foreground">{title}</h2>
        {subtitle && <p className="truncate text-xs text-muted-foreground">{subtitle}</p>}
      </div>
      {action}
    </header>
  );
}
PanelHeader.displayName = "PanelHeader";

/** The pill search box, with a button to empty it. */
export function SearchField({
  value,
  onChange,
  placeholder = "Search people",
  autoFocus,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  return (
    <div className="flex h-11 items-center gap-2 rounded-full bg-muted/70 px-4 focus-within:ring-2 focus-within:ring-brand/40">
      <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        autoFocus={autoFocus}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        className="min-w-0 flex-1 border-0 bg-transparent text-base text-foreground outline-hidden placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
      />
      {value !== "" && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onChange("")}
          className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted-foreground/25 text-foreground hover:bg-muted-foreground/40"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
SearchField.displayName = "SearchField";

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="px-4 pb-1 pt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
      {children}
    </h3>
  );
}
SectionLabel.displayName = "SectionLabel";
