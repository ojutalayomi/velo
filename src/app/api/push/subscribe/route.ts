import { NextResponse } from "next/server";

import { getSessionUserId } from "@/lib/auth";
import { getTeamActorId } from "@/lib/teamSession";
import { normalizeBrowserSubscription, removePushSubscription, savePushSubscription } from "@/lib/push";

/** A device's notifications belong to the person holding it, also while they act as an organization. */
const deviceOwnerId = async () => {
  const userId = await getSessionUserId();
  return userId && ((await getTeamActorId()) ?? userId);
};

export async function POST(request: Request) {
  const userId = await deviceOwnerId();
  if (!userId) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const subscription = normalizeBrowserSubscription(body?.subscription);

  if (!subscription) {
    return NextResponse.json({ message: "Invalid push subscription" }, { status: 400 });
  }

  await savePushSubscription(userId, subscription, request.headers.get("user-agent") ?? "");

  return NextResponse.json({ success: true });
}

export async function DELETE(request: Request) {
  const userId = await deviceOwnerId();
  if (!userId) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const endpoint = typeof body?.endpoint === "string" ? body.endpoint.trim() : "";

  if (!endpoint) {
    return NextResponse.json({ message: "Missing subscription endpoint" }, { status: 400 });
  }

  await removePushSubscription(userId, endpoint);

  return NextResponse.json({ success: true });
}
