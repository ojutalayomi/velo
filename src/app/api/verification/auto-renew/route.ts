import { NextResponse } from "next/server";

import { requireUser } from "@/lib/twoFactorRoute";
import { stopAutoRenew } from "@/lib/verification";

/** Turn automatic renewal off and forget the card. Turning it on happens by paying with a card. */
export async function DELETE() {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  try {
    await stopAutoRenew(auth.userId);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Verification auto-renew error:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}
