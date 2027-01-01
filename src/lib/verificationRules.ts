/**
 * The rules of verification: packages, applications and periods. Pure and client-safe; the database
 * side is `verification.ts`, the money side `verificationPayments.ts`.
 */
import { DEFAULT_BADGE, readBadge } from "@/lib/verificationBadges";

export type VerificationKind = "individual" | "organization";

export const VERIFICATION_CURRENCY = "NGN";
/** Prices are kept in kobo, as Paystack takes them. */
export const MIN_PAID_PRICE_KOBO = 100 * 100;
export const MAX_PRICE_KOBO = 10_000_000 * 100;
/** How long one payment lasts. `null` is "no end", for free packages only. */
export const PERIOD_MONTHS = [1, 3, 6, 12] as const;

export const REAPPLY_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
/** A period can be extended from this long before it ends (or from half way, when it is short). */
export const RENEW_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
/** Automatic renewal charges the card in the last day of the period, and tries this many times. */
export const AUTO_RENEW_WINDOW_MS = 24 * 60 * 60 * 1000;
export const AUTO_RENEW_ATTEMPTS = 3;
export const AUTO_RENEW_RETRY_MS = 8 * 60 * 60 * 1000;

export type PackageInput = {
  name: string;
  description: string;
  kind: VerificationKind;
  /** Kobo; 0 is free. */
  price: number;
  months: number | null;
  active: boolean;
  /** Which badge people on it get ("shape:colour", see `verificationBadges.ts`). */
  badge: string;
  /** Officials and agencies: labelled as such, and every new period needs a new review. */
  government: boolean;
};

export type VerificationPackage = PackageInput & { _id: string };

export type RequestStatus = "pending" | "approved" | "rejected" | "cancelled" | "revoked" | "ended";

type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };
const no = (message: string) => ({ ok: false as const, message });

const text = (value: unknown, max: number): string | null => {
  if (typeof value !== "string") return null;
  const clean = value.trim();
  return clean.length <= max ? clean : null;
};

export function parsePackage(input: unknown): Parsed<PackageInput> {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const name = text(raw.name, 60);
  if (!name) return no("Give the package a name of up to 60 characters.");
  const description = text(raw.description ?? "", 300);
  if (description === null) return no("The description can be up to 300 characters.");
  if (raw.kind !== "individual" && raw.kind !== "organization") return no("Choose who the package is for.");
  const price = raw.price;
  if (typeof price !== "number" || !Number.isInteger(price) || price < 0 || price > MAX_PRICE_KOBO) {
    return no("Enter a valid price.");
  }
  if (price > 0 && price < MIN_PAID_PRICE_KOBO) return no("A paid package must cost at least ₦100. Use 0 for free.");
  const badge = raw.badge ?? DEFAULT_BADGE;
  if (typeof badge !== "string" || !readBadge(badge)) return no("Choose a badge.");
  const months = raw.months ?? null;
  if (months !== null && !PERIOD_MONTHS.includes(months as 1)) return no("Choose how long the package lasts.");
  if (months === null && price > 0) return no("A paid package needs a length.");
  const government = raw.government === true;
  if (government && months === null) return no("A government package needs a length, because each period is reviewed.");
  return {
    ok: true,
    value: { government, name, description, kind: raw.kind, price, months: months as number | null, active: raw.active === true, badge },
  };
}

export type ApplicationInput = { fullName: string; organization: string; reason: string; links: string[] };
export const MAX_APPLICATION_LINKS = 5;

function httpLink(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 300) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function parseApplication(input: unknown, kind: VerificationKind): Parsed<ApplicationInput> {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const fullName = text(raw.fullName, 100);
  if (!fullName) return no("Enter your full name.");
  const organization = kind === "organization" ? text(raw.organization, 100) : "";
  if (kind === "organization" && !organization) return no("Enter the name of the organization.");
  const reason = text(raw.reason, 1000);
  if (!reason || reason.length < 20) return no("Tell us why, in 20 to 1,000 characters.");
  const given = Array.isArray(raw.links) ? raw.links.filter((l) => typeof l !== "string" || l.trim()) : [];
  if (given.length > MAX_APPLICATION_LINKS) return no(`Add up to ${MAX_APPLICATION_LINKS} links.`);
  const links = given.map(httpLink);
  if (links.some((link) => link === null)) return no("Links must start with https:// or http://.");
  if (links.length === 0) return no("Add at least one link that shows who you are.");
  return { ok: true, value: { fullName, organization: organization ?? "", reason, links: links as string[] } };
}

/** The two names a badge vouches for. */
export type AccountNames = { name: string; username: string };

type NamedAccount = { name?: unknown; firstname?: unknown; lastname?: unknown; username?: unknown };
const words = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** A verified organization that is in good standing. */
export const isOrganization = (user: object | null | undefined): boolean => {
  const u = user as { verified?: unknown; verifiedKind?: unknown; suspended?: unknown } | null | undefined;
  return u?.verified === true && u.verifiedKind === "organization" && u.suspended !== true;
};

/** `user` is an account in any shape: a database row, or what a page holds. */
export function accountNames(user: object): AccountNames {
  const { name, firstname, lastname, username } = user as NamedAccount;
  return { name: words(name) || `${words(firstname)} ${words(lastname)}`.trim(), username: words(username) };
}

const plain = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
/** Capitals and extra spaces don't make it another name. */
export const sameNames = (a: AccountNames, b: AccountNames): boolean =>
  plain(a.name) === plain(b.name) && plain(a.username) === plain(b.username);

/** The same day `months` later, or the last day of that month when it is shorter (31 Jan + 1 = 28 Feb). */
export function addMonths(from: Date, months: number): Date {
  const result = new Date(from);
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

/** Where a new period ends: after the current one when that is still running, otherwise from now. */
export function nextExpiry(current: Date | null, months: number | null, now: Date): Date | null {
  if (months === null) return null;
  return addMonths(current && current > now ? current : now, months);
}

export function canRenew(expiresAt: Date | null, months: number | null, now: Date = new Date()): boolean {
  if (expiresAt === null) return false;
  return expiresAt.getTime() - now.getTime() <= renewWindow(months);
}

export const renewWindow = (months: number | null): number =>
  Math.min(RENEW_WINDOW_MS, (months ?? 12) * 15 * 24 * 60 * 60 * 1000);

type Labelled = { verified?: unknown; verifiedKind?: unknown; verifiedGovernment?: unknown };
/** The words beside the badge on a profile, or null for a plain verified person. */
export function verifiedLabel({ verified, verifiedKind, verifiedGovernment }: Labelled): string | null {
  if (verified !== true) return null;
  const organization = verifiedKind === "organization";
  if (verifiedGovernment === true) return organization ? "Government" : "Government official";
  return organization ? "Organization" : null;
}

/** Which reminder is due: 1 day or 7 days before the end, or none. */
export function reminderDue(expiresAt: Date, now: Date): 1 | 7 | null {
  const days = (expiresAt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000);
  if (days <= 0) return null;
  return days <= 1 ? 1 : days <= 7 ? 7 : null;
}

export const formatPrice = (kobo: number): string =>
  kobo === 0
    ? "Free"
    : `₦${(kobo / 100).toLocaleString("en-NG", { minimumFractionDigits: kobo % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

export const formatPeriod = (months: number | null): string =>
  months === null ? "no end date" : months === 12 ? "1 year" : months === 1 ? "1 month" : `${months} months`;

/** What the settings page is told. */
export type VerificationStatus = {
  verified: boolean;
  /** Payments are set up on this server; without that only free packages can be used. */
  paymentsAvailable: boolean;
  current: {
    packageName: string;
    badge: string;
    kind: VerificationKind;
    /** ISO date, or null when it does not end. */
    expiresAt: string | null;
    /** Government badges: from when the next period can be applied for (ISO). */
    reviewFrom: string | null;
    autoRenew: { amount: number; months: number; last4: string; brand: string } | null;
  } | null;
  request: {
    status: RequestStatus;
    note: string;
    package: VerificationPackage | null;
    /** Set after a refusal: when a new application may be sent. */
    canReapplyAt: string | null;
  } | null;
  /** The name or username changed: no badge until an admin approves the new one, or the old one is back. */
  nameCheck: { status: "waiting" | "refused"; note: string; approved: AccountNames } | null;
  /** The approved package can be started, paid for or extended now. */
  canCheckout: boolean;
  canApply: boolean;
  packages: VerificationPackage[];
};
