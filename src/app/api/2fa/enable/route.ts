import { NextRequest, NextResponse } from "next/server";

import { confirmSetup } from "@/lib/twoFactor";
import { noStore, readBody, requireUser, throttleCodeAttempt } from "@/lib/twoFactorRoute";

/** Finishes setup: the first code from the app proves it is set up right. Returns the recovery codes, once. */
export async function POST(request: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  try {
    const limited = await throttleCodeAttempt(auth.userId, request);
    if (limited) return limited;
    const { code } = await readBody(request);
    const done = await confirmSetup(auth.userId, code);
    if (!done) {
      return NextResponse.json({ message: "That code isn't right. Check the app and try again." }, { status: 400 });
    }
    return NextResponse.json({ data: { recoveryCodes: done.recoveryCodes } }, { headers: noStore });
  } catch (error) {
    console.error("2FA enable error:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}
