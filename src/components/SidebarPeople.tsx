"use client";
import Link from "next/link";
import React, { useState } from "react";
import { useSelector } from "react-redux";

import { useUser } from "@/app/providers/UserProvider";
import { UserProfileLazyLoader } from "@/components/imageContent";
import { Button } from "@/components/ui/button";
import { submitFollowUpdate } from "@/lib/followApi";
import { toast } from "@/lib/toast";
import type { RootState } from "@/redux/store";

import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";

export type SidebarPerson = {
  _id: string;
  username: string;
  displayPicture?: string;
  isPrivate?: boolean;
  /** The line under the name, e.g. "3 posts in #velo". */
  note?: string;
};

type Props = {
  title: string;
  people: SidebarPerson[];
  loading: boolean;
  seeAllHref?: string;
  emptyText?: string;
};

type Relation = "following" | "requested";

/** A short list of people with a working Follow button. */
export default function SidebarPeople({ title, people, loading, seeAllHref = "/explore", emptyText }: Props) {
  const { userdata } = useUser();
  const { onlineUsers } = useSelector((state: RootState) => state.utils);
  const [relations, setRelations] = useState<Record<string, Relation | undefined>>({});
  const [busy, setBusy] = useState("");

  const toggle = async (person: SidebarPerson) => {
    if (!userdata._id || busy) return;
    const id = person._id;
    const was = relations[id];
    const follow = was === undefined;
    setBusy(id);
    if (!(follow && person.isPrivate)) setRelations((prev) => ({ ...prev, [id]: follow ? "following" : undefined }));
    try {
      const res = await submitFollowUpdate({ followerId: String(userdata._id), followedId: id, follow });
      if (!res.ok) {
        setRelations((prev) => ({ ...prev, [id]: was }));
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        toast.error(body.message || "Could not update follow status");
        return;
      }
      const outcome = (await res.json().catch(() => ({}))) as { requested?: boolean };
      if (outcome.requested) {
        setRelations((prev) => ({ ...prev, [id]: "requested" }));
        toast.success("Follow request sent");
      }
    } catch {
      setRelations((prev) => ({ ...prev, [id]: was }));
      toast.error("Could not update follow status");
    } finally {
      setBusy("");
    }
  };

  if (!loading && people.length === 0 && !emptyText) return null;

  return (
    <div className="relative z-0 mx-4 max-h-[70%] overflow-auto rounded-xl bg-white p-4 shadow-xs dark:bg-zinc-800">
      <div className="mb-6 flex items-center justify-between">
        <h2 className="text-lg font-semibold">{title}</h2>
        <Link href={seeAllHref} className="text-sm text-brand transition-colors hover:text-brand/80">
          See All
        </Link>
      </div>
      <div className="space-y-4">
        {loading ? (
          <div className="flex cursor-progress flex-col space-y-3">
            {Array.from({ length: 4 }, (_, i) => (
              <UserProfileLazyLoader key={i} />
            ))}
          </div>
        ) : people.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">{emptyText}</p>
        ) : (
          people.map((person) => {
            const relation = relations[person._id];
            return (
              <Link key={person._id} href={`/${person.username}`} className="group flex items-center justify-between gap-3">
                <div className="relative">
                  <Avatar className="shadow-xl">
                    <AvatarImage src={person.displayPicture} className="rounded-full object-cover" />
                    <AvatarFallback className="outline-solid">{person.username?.slice(0, 2)}</AvatarFallback>
                  </Avatar>
                  {onlineUsers.includes(person._id) && (
                    <div className="absolute -bottom-1 -right-1 size-3 rounded-full border-2 border-white bg-green-500 dark:border-zinc-800" />
                  )}
                </div>
                <div className="flex-1 overflow-auto">
                  <p className="truncate text-sm font-medium">{person.username}</p>
                  <p className="truncate text-xs text-gray-500 dark:text-gray-400">{person.note ?? "Suggested for you"}</p>
                </div>
                <Button
                  variant="link"
                  disabled={busy === person._id}
                  className="text-sm font-medium text-brand transition-colors hover:text-brand/80"
                  onClick={(event) => {
                    event.preventDefault();
                    void toggle(person);
                  }}
                >
                  {relation === "following" ? "Following" : relation === "requested" ? "Requested" : "Follow"}
                </Button>
              </Link>
            );
          })
        )}
      </div>
    </div>
  );
}
