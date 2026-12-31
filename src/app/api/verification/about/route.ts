import { NextRequest, NextResponse } from "next/server";

import { verificationAbout } from "@/lib/verificationAbout";

/** GET ?userId=: what a badge stands for. Public, like the badge. */
export async function GET(request: NextRequest) {
  try {
    const about = await verificationAbout(request.nextUrl.searchParams.get("userId") ?? "");
    if (!about) return NextResponse.json({ message: "This account isn't verified right now." }, { status: 404 });
    return NextResponse.json({ data: about }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Verification details error:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}
