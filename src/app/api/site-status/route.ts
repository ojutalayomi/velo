import { NextResponse } from "next/server";

import { getSessionUserId } from "@/lib/auth";
import { getPostLimits } from "@/lib/postLimitsState";
import { readOnlyReason } from "@/lib/readOnly";
import { getReadOnlyState } from "@/lib/readOnlyState";

/** Whether writes are refused for the person asking (the whole site, or their account), and why, and how long a caption may be. Public. */
export async function GET() {
  const [state, postLimits] = await Promise.all([
    getSessionUserId().catch(() => null).then(getReadOnlyState),
    getPostLimits(),
  ]);
  const message = readOnlyReason(state);
  return NextResponse.json(
    { readOnly: message !== null, message, postLimits },
    { headers: { "Cache-Control": "no-store" } }
  );
}
