import { NextRequest, NextResponse } from "next/server";

import { cronAuthorized } from "@/lib/cronAuth";
import { applyAllDueEmailChanges } from "@/lib/emailChange";

/**
 * Applies the email changes whose 24 hour hold is over. Called by a scheduler: GET with
 * `Authorization: Bearer <CRON_SECRET>` (Vercel Cron sends exactly this). Safe to call as often as
 * wanted, and a change is also applied when someone signs in with either address, so a missed run
 * only delays it.
 */
export async function GET(request: NextRequest) {
  if (!cronAuthorized(request.headers.get("authorization"))) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json({ data: await applyAllDueEmailChanges() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Email change sweep error:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}
