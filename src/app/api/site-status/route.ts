import { NextResponse } from "next/server";

import { getSessionUserId } from "@/lib/auth";
import { readOnlyReason } from "@/lib/readOnly";
import { getReadOnlyState } from "@/lib/readOnlyState";

/** Whether writes are refused for the person asking (the whole site, or their account), and why. Public. */
export async function GET() {
  const state = await getReadOnlyState(await getSessionUserId().catch(() => null));
  const message = readOnlyReason(state);
  return NextResponse.json(
    { readOnly: message !== null, message },
    { headers: { "Cache-Control": "no-store" } }
  );
}
