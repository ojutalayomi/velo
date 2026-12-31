"use client";
import { Clock, UserMinus2, UserPlus2 } from "lucide-react";
import React, { useState } from "react";

import { Button } from "@/components/ui/button";
import { submitFollowUpdate } from "@/lib/followApi";
import { toast } from "@/lib/toast";
import type { UserData } from "@/lib/types/user";

type FollowState = Pick<UserData, "isFollowing" | "isRequested" | "followers">;

/** Follow / Unfollow / Requested on the "new chat" intro. The label changes once the server has answered. */
export function FollowPersonButton({
  viewerId,
  person,
  onChange,
}: {
  viewerId: string;
  person: UserData;
  onChange: (next: Partial<FollowState>) => void;
}) {
  const [busy, setBusy] = useState(false);
  const following = !!person.isFollowing;
  const requested = !following && !!person.isRequested;

  const toggle = async () => {
    if (busy) return;
    const follow = !(following || requested);
    setBusy(true);
    try {
      const res = await submitFollowUpdate({ followerId: viewerId, followedId: String(person._id), follow });
      const body = (await res.json().catch(() => ({}))) as {
        message?: string;
        requested?: boolean;
        cancelled?: boolean;
        alreadyFollowing?: boolean;
        notFollowing?: boolean;
      };
      if (!res.ok) {
        toast.error(body.message || "Could not update follow status");
        return;
      }
      if (body.requested) {
        onChange({ isFollowing: false, isRequested: true });
        toast.success("Follow request sent");
        return;
      }
      // Only a real follow or unfollow moves the count.
      const moved = !(body.cancelled || body.alreadyFollowing || body.notFollowing);
      const count = person.followers;
      onChange({
        isFollowing: follow,
        isRequested: false,
        ...(moved && typeof count === "number" ? { followers: Math.max(0, count + (follow ? 1 : -1)) } : {}),
      });
    } catch {
      toast.error("Could not update follow status");
    } finally {
      setBusy(false);
    }
  };

  const Icon = following ? UserMinus2 : requested ? Clock : UserPlus2;
  return (
    <Button
      type="button"
      variant={requested ? "outline" : "default"}
      className={requested ? undefined : "bg-brand text-white hover:bg-brand/95"}
      onClick={toggle}
      disabled={busy}
      aria-busy={busy}
    >
      <Icon className="size-4" />
      {following ? "Unfollow" : requested ? "Requested" : "Follow"}
    </Button>
  );
}
