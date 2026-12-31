import { NextRequest, NextResponse } from "next/server";

import { sweepAccountDeletions } from "@/lib/accountDeletion";
import { cronAuthorized, sharedSecretMatches } from "@/lib/cronAuth";
import { sweepVerifications } from "@/lib/verificationPayments";

/**
 * The hourly sweep: verification periods are renewed, ended and reminded about, and accounts whose
 * 14 day hold is over are deleted (here too, so nothing needs a second call). The socket server calls it every hour with the secret the two servers
 * already share (`x-push-secret`); a scheduler with `Authorization: Bearer <CRON_SECRET>` works too.
 */
export async function GET(request: NextRequest) {
  const allowed =
    cronAuthorized(request.headers.get("authorization")) || sharedSecretMatches(request.headers.get("x-push-secret"));
  if (!allowed) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  // Apart, so a problem in one never holds up the other.
  const [verifications, deletions] = await Promise.allSettled([sweepVerifications(), sweepAccountDeletions()]);
  for (const result of [verifications, deletions]) if (result.status === "rejected") console.error("Hourly sweep error:", result.reason);
  if (verifications.status === "rejected" || deletions.status === "rejected") {
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
  return NextResponse.json(
    { data: { ...verifications.value, accountDeletions: deletions.value } },
    { headers: { "Cache-Control": "no-store" } }
  );
}
