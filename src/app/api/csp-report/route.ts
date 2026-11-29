import { NextResponse } from "next/server";

const MAX_BYTES = 8 * 1024;

/**
 * Receives Content-Security-Policy violation reports (see src/lib/security-headers.mjs). Anyone can post
 * here, so the body is size-capped and only a few short fields are logged, never stored or trusted.
 */
export async function POST(request: Request) {
  const text = await request.text().catch(() => "");
  if (text.length <= MAX_BYTES) {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const report = (parsed["csp-report"] ?? parsed) as Record<string, unknown>;
      const field = (key: string) => String(report[key] ?? "").slice(0, 200);
      console.warn(
        `[csp] ${field("effective-directive") || field("violated-directive")} blocked ${field("blocked-uri") || field("blockedURL")} on ${field("document-uri") || field("documentURL")}`
      );
    } catch {
      // Not a report: nothing to log.
    }
  }
  return new NextResponse(null, { status: 204 });
}
