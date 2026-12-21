import { clientAddress, UNKNOWN_ADDRESS } from "@/lib/authThrottle";
import type { SessionOrigin } from "@/lib/sessionMeta";

// Server only (it reads the request address through `authThrottle`, which uses node:crypto).
// The types and `locationLabel` live in `sessionMeta.ts`, which the browser may import.

const MAX = 80;
const clip = (value: string) => value.trim().slice(0, MAX);

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * The address and rough location of a request. Forwarded headers and the host's geo headers are
 * only believed on Vercel, which sets them itself (anywhere else a client could write them).
 * `get` reads a header by lower-case name, so this works for Node requests and Fetch `Headers` alike.
 */
export function originFromHeaders(
  get: (name: string) => string | null | undefined,
  remoteAddress?: string,
  trusted: boolean = process.env.VERCEL === "1"
): SessionOrigin {
  const address = clientAddress({ "x-forwarded-for": get("x-forwarded-for") ?? undefined }, remoteAddress, trusted);
  const origin: SessionOrigin = {};
  if (address !== UNKNOWN_ADDRESS) origin.ip = clip(address);
  if (trusted) {
    const city = get("x-vercel-ip-city");
    const country = get("x-vercel-ip-country");
    const location = {
      ...(city ? { city: clip(decode(city)) } : {}),
      ...(country && /^[A-Za-z]{2}$/.test(country.trim()) ? { country: country.trim().toUpperCase() } : {}),
    };
    if (location.city || location.country) origin.location = location;
  }
  return origin;
}

/** For a Node `IncomingMessage`-style header bag (the older API routes). */
export function originFromNodeHeaders(
  headers: Record<string, string | string[] | undefined>,
  remoteAddress?: string
): SessionOrigin {
  return originFromHeaders((name) => {
    const value = headers[name];
    return Array.isArray(value) ? value[0] : value;
  }, remoteAddress);
}
