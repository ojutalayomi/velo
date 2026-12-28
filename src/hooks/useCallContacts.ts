"use client";

import { useMemo } from "react";
import { useSelector } from "react-redux";

import type { CallPerson } from "@/lib/call/callState";
import type { RootState } from "@/redux/store";

/** People the viewer can ring: everyone they have a one-to-one chat with, latest chat first. */
export function useCallContacts(): CallPerson[] {
  const conversations = useSelector((state: RootState) => state.chat.conversations);
  const myId = useSelector((state: RootState) => state.user.userdata?._id);
  return useMemo(() => {
    const people = new Map<string, CallPerson>();
    const recent = [...(conversations ?? [])].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
    for (const chat of recent) {
      if (chat.type !== "DM" || chat.isBot || chat.deleted) continue;
      const id = chat.participants?.find((participant) => participant !== myId);
      if (id && !people.has(id))
        people.set(id, { id, name: chat.name, avatar: chat.displayPicture });
    }
    return [...people.values()];
  }, [conversations, myId]);
}
