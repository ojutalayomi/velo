import { NextRequest, NextResponse } from "next/server";

import { cronAuthorized, sharedSecretMatches } from "@/lib/cronAuth";
import { sweepVerifications } from "@/lib/verificationPayments";

/**
 * Renews, ends and reminds. The socket server calls it every hour with the secret the two servers
 * already share (`x-push-secret`); a scheduler with `Authorization: Bearer <CRON_SECRET>` works too.
 */
export async function GET(request: NextRequest) {
  const allowed =
    cronAuthorized(request.headers.get("authorization")) || sharedSecretMatches(request.headers.get("x-push-secret"));
  if (!allowed) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json({ data: await sweepVerifications() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Verification sweep error:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}
