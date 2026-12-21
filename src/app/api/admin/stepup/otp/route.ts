import { NextRequest, NextResponse } from "next/server";

import { getAdminUser, logAdminAction, setAdminStepUpCookie } from "@/lib/admin";
import { getTwoFactorStatus, verifySecondFactor } from "@/lib/twoFactor";
import { readBody, throttleCodeAttempt } from "@/lib/twoFactorRoute";

/**
 * POST /api/admin/stepup/otp: the admin area's other way in. A code from the admin's authenticator
 * app (or a recovery code) instead of a passkey; it needs two-factor to be on for this admin, and
 * gives the same 15 minutes of access. Attempts are throttled like any other second-factor check.
 */
export async function POST(request: NextRequest) {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ message: "Forbidden" }, { status: 403 });

  try {
    const limited = await throttleCodeAttempt(admin._id, request);
    if (limited) return limited;

    if (!(await getTwoFactorStatus(admin._id)).enabled) {
      return NextResponse.json(
        { message: "Turn on two-factor authentication in Privacy and security to use a code here." },
        { status: 409 }
      );
    }

    const { code } = await readBody(request);
    const result = await verifySecondFactor(admin._id, code);
    if (!result.ok) return NextResponse.json({ message: "That code isn't right." }, { status: 400 });

    await logAdminAction({
      adminId: admin._id,
      action: "admin_stepup",
      targetId: admin._id,
      details: { method: result.method === "recovery" ? "recovery_code" : "otp" },
    });

    const res = NextResponse.json({ verified: true });
    await setAdminStepUpCookie(res, admin._id);
    return res;
  } catch (error) {
    console.error("Admin OTP step-up error:", error);
    return NextResponse.json({ message: "Failed to verify" }, { status: 500 });
  }
}
