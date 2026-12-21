import { NextResponse } from "next/server";

import { getTwoFactorStatus } from "@/lib/twoFactor";
import { noStore, requireUser } from "@/lib/twoFactorRoute";

/** Whether two-factor is on for the signed-in user, and how many recovery codes are left. */
export async function GET() {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  try {
    return NextResponse.json({ data: await getTwoFactorStatus(auth.userId) }, { headers: noStore });
  } catch (error) {
    console.error("2FA status error:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}
