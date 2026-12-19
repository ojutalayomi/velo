"use client";
import { usePathname } from "next/navigation";
import React from "react";

import { useUser } from "@/app/providers/UserProvider";
import { ExploreSearchPanel } from "@/components/ExploreSearchPanel";
import { Footer } from "@/components/Footer";
import TrendingTopics from "@/components/TrendingTopics";
import ImageContent from "@/components/imageContent";
import SidebarPeople from "@/components/SidebarPeople";
import { useHashtagVoices } from "@/hooks/useHashtagVoices";
import { useSidebarPeople } from "@/hooks/useSidebarPeople";
import { sidebarContextFor } from "@/lib/sidebarContext";
import { cn } from "@/lib/utils";

const RightSideBar = ({ className, ...props }: { className?: string; props?: HTMLDivElement }) => {
  const { userdata } = useUser();
  const pathname = usePathname();
  const context = sidebarContextFor(pathname);
  const excluded = context.kind === "profile" || context.kind === "post" ? context.username : undefined;
  const suggestions = useSidebarPeople(userdata._id, excluded);
  const voices = useHashtagVoices(context.kind === "hashtag" ? context.tag : "", userdata._id);

  // Someone already listed under the hashtag is not suggested again below it.
  const listed = new Set(context.kind === "hashtag" ? voices.people.map((person) => person._id) : []);
  const suggestedPeople = suggestions.people.filter((person) => !listed.has(person._id));
  const showOwnCard = context.kind !== "discover";
  const peopleBlock =
    context.kind === "profile" || context.kind === "post" ? (
      <SidebarPeople title="More people to follow" people={suggestedPeople} loading={suggestions.loading} />
    ) : (
      <SidebarPeople title="Suggested for you" people={suggestedPeople} loading={suggestions.loading} />
    );
  const trendsBlock = (
    <div className="relative z-0 mx-4">
      <TrendingTopics
        exclude={context.kind === "hashtag" ? context.tag : undefined}
        title={context.kind === "hashtag" ? "Other trends" : "Trending"}
      />
    </div>
  );

  return (
    <div
      className={cn(
        `${pathname?.includes("/accounts") || pathname?.includes("/chats") || pathname?.includes("/compose") || pathname?.includes("/admin") ? "hidden!" : ""} max-h-screen overflow-auto border-l min-h-screen hidden md:block w-2/5 dark:bg-zinc-950 dark:text-slate-200 bg-gray-50`,
        className
      )}
      {...props}
    >
      {/* Search Bar */}
      <div className="sticky top-0 z-30 mx-auto w-full bg-gray-50 px-4 py-2 dark:bg-zinc-950">
        <ExploreSearchPanel variant="sidebar" className="w-full" />
      </div>
      <div className="mx-auto max-h-full max-w-md space-y-4 overflow-auto">

        {showOwnCard && (
          <div className="relative z-0 mx-4">
            <ImageContent userdata={userdata} />
          </div>
        )}

        {context.kind === "hashtag" && (
          <SidebarPeople
            title={`Posting about #${context.tag}`}
            people={voices.people}
            loading={voices.loading}
            emptyText="No one new to follow in this topic yet."
          />
        )}

        {context.kind === "discover" ? (
          <>
            {trendsBlock}
            {peopleBlock}
          </>
        ) : context.kind === "hashtag" ? (
          <>
            {trendsBlock}
            {peopleBlock}
          </>
        ) : (
          <>
            {peopleBlock}
            {trendsBlock}
          </>
        )}

        {/* Footer */}
        <Footer />
      </div>
    </div>
  );
};

export default RightSideBar;
