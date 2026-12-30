import { headers } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

import { consumeThrottles } from "@/lib/authThrottle";
import { siteUrl } from "@/lib/siteUrl";
import { readBody, requireUser } from "@/lib/twoFactorRoute";
import { verificationCollections } from "@/lib/verification";
import { checkout } from "@/lib/verificationPayments";

/**
 * Start, pay for or renew the approved package: POST { autoRenew? }. Answers with Paystack's payment
 * page, or `url: null` when the package is free and has already been applied. `autoRenew` is the
 * person's own choice and lets the card be charged again each period.
 */
export async function POST(request: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  try {
    const body = await readBody(request);
    const { db } = await verificationCollections();
    const throttle = await consumeThrottles(db, [
      { name: "verification-checkout", subject: auth.userId, limit: 20, windowSeconds: 60 * 60 },
    ]);
    if (!throttle.allowed) return NextResponse.json({ message: "Too many attempts. Please try again later." }, { status: 429 });

    const result = await checkout(auth.userId, body.autoRenew === true, `${siteUrl(await headers())}account/verification`);
    if (!result.ok) return NextResponse.json({ message: result.message }, { status: result.status });
    return NextResponse.json({ data: { url: result.url } });
  } catch (error) {
    console.error("Verification checkout error:", error);
    return NextResponse.json({ message: "Could not start the payment. Try again." }, { status: 502 });
  }
}
