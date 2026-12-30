import { ObjectId } from "mongodb";
import { NextRequest, NextResponse } from "next/server";

import { consumeThrottles } from "@/lib/authThrottle";
import { noStore, readBody, requireUser } from "@/lib/twoFactorRoute";
import { applyForVerification, cancelApplication, getVerificationStatus, verificationCollections } from "@/lib/verification";
import { parseApplication } from "@/lib/verificationRules";

const failed = (what: string, error: unknown) => {
  console.error(`Verification ${what} error:`, error);
  return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
};

/** Everything the verification page shows: the badge, the application, the packages on offer. */
export async function GET() {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  try {
    return NextResponse.json({ data: await getVerificationStatus(auth.userId) }, { headers: noStore });
  } catch (error) {
    return failed("status", error);
  }
}

/** Apply: POST { packageId, fullName, organization?, reason, links }. An admin decides. */
export async function POST(request: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  try {
    const body = await readBody(request);
    const all = await verificationCollections();
    const pkg =
      typeof body.packageId === "string" && ObjectId.isValid(body.packageId)
        ? await all.packages.findOne({ _id: new ObjectId(body.packageId), active: true })
        : null;
    if (!pkg) return NextResponse.json({ message: "Choose a package." }, { status: 400 });
    const form = parseApplication(body, pkg.kind);
    if (!form.ok) return NextResponse.json({ message: form.message }, { status: 400 });

    const throttle = await consumeThrottles(all.db, [
      { name: "verification-apply", subject: auth.userId, limit: 10, windowSeconds: 24 * 60 * 60 },
    ]);
    if (!throttle.allowed) return NextResponse.json({ message: "Too many applications. Try again tomorrow." }, { status: 429 });

    const result = await applyForVerification(auth.userId, pkg, form.value);
    if (!result.ok) return NextResponse.json({ message: result.message }, { status: result.status });
    return NextResponse.json({ data: await getVerificationStatus(auth.userId) }, { status: 201 });
  } catch (error) {
    return failed("application", error);
  }
}

/** Withdraw the application. */
export async function DELETE() {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  try {
    const result = await cancelApplication(auth.userId);
    if (!result.ok) return NextResponse.json({ message: result.message }, { status: result.status });
    return NextResponse.json({ data: await getVerificationStatus(auth.userId) });
  } catch (error) {
    return failed("cancel", error);
  }
}
