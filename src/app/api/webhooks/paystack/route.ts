import { NextRequest, NextResponse } from "next/server";

import { isPaystackSignature } from "@/lib/paystack";
import { settlePayment } from "@/lib/verificationPayments";

/**
 * Paystack tells us about payments here. The signature proves who is calling; what they say is
 * still only a hint to look the payment up ourselves. An error answer makes Paystack try again.
 */
export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (!isPaystackSignature(raw, request.headers.get("x-paystack-signature"))) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }
  try {
    const event = JSON.parse(raw) as { event?: unknown; data?: { reference?: unknown } };
    // References that are not ours (other uses of the same Paystack account) are simply ignored.
    if (event.event === "charge.success" && typeof event.data?.reference === "string") {
      await settlePayment(event.data.reference);
    }
    return NextResponse.json({ received: true });
  } catch (error) {
    console.error("Paystack webhook error:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}
