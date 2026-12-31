import { NextRequest, NextResponse } from "next/server";

import { listAffiliates } from "@/lib/affiliations";

/** GET ?username=: the people a verified organization lists. Public, like the profile it is on. */
export async function GET(request: NextRequest) {
  try {
    const people = await listAffiliates(request.nextUrl.searchParams.get("username") ?? "");
    if (!people) return NextResponse.json({ message: "This account doesn't list any people." }, { status: 404 });
    return NextResponse.json({ data: people }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Affiliates error:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}
