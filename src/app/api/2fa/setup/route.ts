import { toDataURL } from "qrcode";
import { NextResponse } from "next/server";

import { MongoDBClient } from "@/lib/mongodb";
import { otpauthUri } from "@/lib/totp";
import { beginSetup, ISSUER } from "@/lib/twoFactor";
import { noStore, requireUser } from "@/lib/twoFactorRoute";
import { ObjectId } from "mongodb";

/**
 * Starts two-factor setup: a fresh secret (nothing is on yet), as a link, a QR code and the key to
 * type by hand. Calling it again replaces the secret, so an abandoned setup leaves nothing behind.
 */
export async function POST() {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  try {
    const started = await beginSetup(auth.userId);
    if ("error" in started) {
      return NextResponse.json({ message: "Two-factor sign-in is already on" }, { status: 409 });
    }
    const db = await new MongoDBClient().init();
    const user = ObjectId.isValid(auth.userId)
      ? await db.users().findOne({ _id: new ObjectId(auth.userId) }, { projection: { email: 1, username: 1 } })
      : null;
    const uri = otpauthUri({ secret: started.secret, account: user?.email || user?.username || "account", issuer: ISSUER });
    const qr = await toDataURL(uri, { margin: 1, width: 240, errorCorrectionLevel: "M" });
    return NextResponse.json({ data: { secret: started.secret, uri, qr } }, { headers: noStore });
  } catch (error) {
    console.error("2FA setup error:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}
