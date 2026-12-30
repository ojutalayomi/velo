import { NextRequest, NextResponse } from "next/server";

import { readBody, requireUser } from "@/lib/twoFactorRoute";
import { settlePayment } from "@/lib/verificationPayments";

/** Back from Paystack: POST { reference }. Looks the person's own payment up and applies it. */
export async function POST(request: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  try {
    const { reference } = await readBody(request);
    if (typeof reference !== "string" || !reference || reference.length > 100) {
      return NextResponse.json({ message: "Invalid payment" }, { status: 400 });
    }
    return NextResponse.json({ data: { status: await settlePayment(reference, auth.userId) } });
  } catch (error) {
    console.error("Verification payment check error:", error);
    return NextResponse.json({ message: "Could not check the payment. Try again." }, { status: 502 });
  }
}
