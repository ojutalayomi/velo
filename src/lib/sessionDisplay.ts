import { locationLabel, type SessionOrigin, type SignInMethod } from "@/lib/sessionMeta";

/** What `GET /api/user/devices` sends for each signed-in session. */
export interface DeviceSession {
  id: string;
  userId: string;
  deviceInfo: {
    browser?: { name?: string; version?: string };
    os?: { name?: string; version?: string };
    device?: { model?: string; type?: string; vendor?: string };
    ua?: string;
  };
  createdAt: string;
  expiresAt: string;
  lastActiveAt?: string;
  ip?: string;
  location?: SessionOrigin["location"];
  method?: SignInMethod;
  isCurrent: boolean;
  /** The team member using this session as the organization. */
  teamMember?: string;
}

export const isMobileDevice = (info: DeviceSession["deviceInfo"]): boolean =>
  info.device?.type === "mobile" || info.device?.type === "tablet";

/** "Chrome on macOS 14", or the phone's own name ("Samsung Galaxy S23") when the browser says it. */
export function deviceTitle(info: DeviceSession["deviceInfo"]): string {
  const { browser, os, device } = info;
  if (isMobileDevice(info) && device?.model) return [device.vendor, device.model].filter(Boolean).join(" ");
  const osName = os?.name ? (os.version ? `${os.name} ${os.version}` : os.name) : "";
  if (browser?.name && osName) return `${browser.name} on ${osName}`;
  return browser?.name || osName || "Unknown device";
}

/** The browser and system, when the title used the phone's name. Empty otherwise (the title already said it). */
export function deviceSubtitle(info: DeviceSession["deviceInfo"]): string {
  if (!(isMobileDevice(info) && info.device?.model)) return "";
  const osName = info.os?.name ? (info.os.version ? `${info.os.name} ${info.os.version}` : info.os.name) : "";
  return [info.browser?.name, osName].filter(Boolean).join(" · ");
}

export function ago(iso: string, now: number = Date.now()): string {
  const diff = now - Date.parse(iso);
  if (Number.isNaN(diff)) return "";
  const mins = Math.floor(Math.max(0, diff) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} minute${mins === 1 ? "" : "s"} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

const ACTIVE_NOW_MS = 5 * 60_000;

/** "Active now" for this device or one used in the last few minutes; otherwise when it was last used (empty for sessions from before activity was recorded). */
export function activityLabel(session: Pick<DeviceSession, "lastActiveAt" | "createdAt" | "isCurrent">, now: number = Date.now()): string {
  if (session.isCurrent) return "Active now";
  const last = session.lastActiveAt ?? session.createdAt;
  const t = Date.parse(last);
  if (!Number.isNaN(t) && now - t < ACTIVE_NOW_MS && session.lastActiveAt) return "Active now";
  return session.lastActiveAt ? `Last active ${ago(last, now)}` : "";
}

const METHODS: Record<SignInMethod, string> = {
  password: "Password",
  password_2fa: "Password and two-factor code",
  passkey: "Passkey",
  google: "Google",
  team: "Team member",
};
export const methodLabel = (method: string | undefined): string | null =>
  method && Object.hasOwn(METHODS, method) ? METHODS[method as SignInMethod] : null;

export function signedInOn(createdAt: string): string {
  const t = Date.parse(createdAt);
  return Number.isNaN(t)
    ? ""
    : new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** "Expires in 12 days", for sessions that will end by themselves. */
export function expiryLabel(expiresAt: string, now: number = Date.now()): string {
  const left = Date.parse(expiresAt) - now;
  if (Number.isNaN(left)) return "";
  if (left <= 0) return "Expired";
  const days = Math.ceil(left / 86_400_000);
  return days <= 1 ? "Expires today" : `Expires in ${days} days`;
}

/** This device first, then the most recently used. */
export function sortSessions<T extends Pick<DeviceSession, "isCurrent" | "lastActiveAt" | "createdAt">>(sessions: T[]): T[] {
  const used = (s: T) => Date.parse(s.lastActiveAt ?? s.createdAt) || 0;
  return [...sessions].sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || used(b) - used(a));
}

function startedLine(method: string | null, createdAt: string): string {
  const day = signedInOn(createdAt);
  return [method, day && `started ${day}`].filter(Boolean).join(" · ");
}

/** The detail lines under a session's title, in order, with nothing blank. */
export function sessionDetails(session: DeviceSession, now: number = Date.now()): string[] {
  return [
    session.teamMember ? `Used by @${session.teamMember}` : "",
    deviceSubtitle(session.deviceInfo),
    locationLabel(session.location) ?? "",
    session.ip ? `IP address ${session.ip}` : "IP address not recorded",
    startedLine(methodLabel(session.method), session.createdAt),
    session.isCurrent ? "" : expiryLabel(session.expiresAt, now),
  ].filter(Boolean);
}
