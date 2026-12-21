import { NextRequest, NextResponse } from "next/server";

import { requestInfo, sendSecurityNotice } from "@/lib/securityNotice";
import { disableTwoFactor, verifySecondFactor } from "@/lib/twoFactor";
import { readBody, requireUser, throttleCodeAttempt } from "@/lib/twoFactorRoute";

/** Turns two-factor off. Needs a current code (or a recovery code): a stolen session alone cannot remove it. */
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
    await disableTwoFactor(auth.userId);
    await sendSecurityNotice(auth.userId, "two_factor_disabled", requestInfo(request.headers));
    return NextResponse.json({ data: { enabled: false } });
  } catch (error) {
    console.error("2FA disable error:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}
