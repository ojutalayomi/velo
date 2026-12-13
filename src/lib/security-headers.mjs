/**
 * Security headers for every page. Kept apart from next.config.mjs so a test can read them.
 *
 * Two policies are sent:
 *  - an enforced one that only holds back what no page here needs (plugins, <base> tricks, being
 *    framed), so it cannot break a page;
 *  - the full allow-list as report-only. It names every place the browser may fetch from, so a
 *    stolen-data request to a stranger's server would be reported. Violations are logged by
 *    /api/csp-report; once they stop, move the report-only value into the enforced header.
 *    Scripts still allow 'unsafe-inline' there: removing that needs a per-request nonce, which
 *    makes every page dynamic (see node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md).
 */

const BUCKETS = ["post-s", "files-for-chat", "profile-display-images", "profile-banner-images"];

/**
 * Regions our buckets are read from. A CSP host may only put a wildcard in its first label, so
 * `bucket.s3.*.amazonaws.com` is invalid (browsers drop it): each region is spelled out. Signed
 * links for private files use the regional spelling, so it must be listed.
 */
export const BUCKET_REGIONS = ["us-east-1"];

/** `bucket.s3.amazonaws.com` and its regional spelling, for each of our buckets. */
export const bucketHosts = BUCKETS.flatMap((bucket) => [
  `${bucket}.s3.amazonaws.com`,
  ...BUCKET_REGIONS.map((region) => `${bucket}.s3.${region}.amazonaws.com`),
]);

/** Older links are path-style: `s3.amazonaws.com/<bucket>/<key>`. */
export const pathStylePrefixes = BUCKETS.map((bucket) => `https://s3.amazonaws.com/${bucket}/`);

/** The socket server's http(s) and ws(s) origins, from NEXT_PUBLIC_SOCKET_URL (which may be written either way). */
export function socketOrigins(raw) {
  try {
    const url = new URL(raw);
    return [`https://${url.host}`, `wss://${url.host}`, ...(url.hostname === "localhost" ? [`http://${url.host}`, `ws://${url.host}`] : [])];
  } catch {
    return [];
  }
}

/** The origin of a plain http(s) address (the link preview service), or nothing when it is not one. */
export function httpOrigin(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? [url.origin] : [];
  } catch {
    return [];
  }
}

export function contentSecurityPolicy({ socketUrl = "", linkPreviewUrl = "", dev = false } = {}) {
  const buckets = [...bucketHosts.map((host) => `https://${host}`), ...pathStylePrefixes];
  const sources = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", ...buckets, "https://static.klipy.com", "https://*.googleusercontent.com", "https://*.openstreetmap.org", "https://images.unsplash.com", "https://pbs.twimg.com"],
    "media-src": ["'self'", "blob:", ...buckets, "https://static.klipy.com"],
    "font-src": ["'self'", "data:"],
    "connect-src": ["'self'", ...socketOrigins(socketUrl), ...httpOrigin(linkPreviewUrl), ...buckets, "https://api.klipy.com", "https://rtc.live.cloudflare.com"],
    "worker-src": ["'self'", "blob:"],
    "manifest-src": ["'self'"],
    "frame-src": ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(sources).map(([name, values]) => `${name} ${values.join(" ")}`).join("; ");
}

/** What is enforced today: nothing here can break a page that was working. */
export const ENFORCED_CSP = "object-src 'none'; base-uri 'self'; frame-ancestors 'none'";

export function securityHeaders({ socketUrl = "", linkPreviewUrl = "", dev = false } = {}) {
  return [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // Calls, voice notes and shared locations need these three, and only from our own pages.
    { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self), payment=(), usb=(), serial=(), bluetooth=(), interest-cohort=()" },
    // Sign-in with a provider is a full-page redirect, so a popup-friendly value is enough here.
    { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
    { key: "Content-Security-Policy", value: ENFORCED_CSP },
    { key: "Content-Security-Policy-Report-Only", value: `${contentSecurityPolicy({ socketUrl, linkPreviewUrl, dev })}; report-uri /api/csp-report` },
    ...(dev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]),
  ];
}
