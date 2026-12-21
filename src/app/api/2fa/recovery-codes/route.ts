import { NextRequest, NextResponse } from "next/server";

import { requestInfo, sendSecurityNotice } from "@/lib/securityNotice";
import { regenerateRecoveryCodes, verifySecondFactor } from "@/lib/twoFactor";
import { noStore, readBody, requireUser, throttleCodeAttempt } from "@/lib/twoFactorRoute";

/** Replaces the recovery codes with a new set (the old ones stop working). Needs a current code. */
export async function POST(request: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  try {
    const limited = await throttleCodeAttempt(auth.userId, request);
    if (limited) return limited;
    const { code } = await readBody(request);
    if (!(await verifySecondFactor(auth.userId, code)).ok) {
      return NextResponse.json({ message: "That code isn't right." }, { status: 400 });
    }
    const recoveryCodes = await regenerateRecoveryCodes(auth.userId);
    if (!recoveryCodes) return NextResponse.json({ message: "Two-factor sign-in is not on" }, { status: 409 });
    await sendSecurityNotice(auth.userId, "recovery_codes_regenerated", requestInfo(request.headers));
    return NextResponse.json({ data: { recoveryCodes } }, { headers: noStore });
  } catch (error) {
    console.error("2FA recovery codes error:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}
