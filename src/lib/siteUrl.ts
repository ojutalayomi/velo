/**
 * The public base URL for links in emails ("https://host/"). The configured one wins: the Host
 * header is the fallback for local development only, because a link built from a header the caller
 * can influence could point a victim's email at someone else's site.
 */
export function siteUrl(headers: Pick<Headers, "get">): string {
  const configured = (process.env.NEXT_PUBLIC_BASE_URL || "").replace(/\/+$/, "");
  if (configured) return `${configured}/`;
  return `${headers.get("x-forwarded-proto") || "http"}://${headers.get("host")}/`;
}
