import { ObjectId } from "mongodb";
import { NextRequest, NextResponse } from "next/server";

import { badgesOf } from "@/lib/verification";
import { MAX_BADGE_IDS } from "@/lib/verificationBadges";

/** GET ?ids=a,b: which badge these people have. Public, like the badge. People with the usual tick are left out. */
export async function GET(request: NextRequest) {
  const ids = [...new Set((request.nextUrl.searchParams.get("ids") ?? "").split(","))].filter((id) => ObjectId.isValid(id));
  if (ids.length === 0 || ids.length > MAX_BADGE_IDS) return NextResponse.json({ message: "Invalid request" }, { status: 400 });
  try {
    return NextResponse.json({ data: await badgesOf(ids) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Badges error:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}
