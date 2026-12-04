"use client";

import { Loader2 } from "lucide-react";
import { Suspense } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { fetchUsersSearchPage } from "@/lib/getStatus";
import { CaptionSearchFeed, type SearchTab } from "@/components/CaptionSearchFeed";

function SearchPageInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const q = searchParams?.get("q") ?? "";
  const tabParam = searchParams?.get("tab");
  const tab: SearchTab = tabParam === "people" ? "people" : "posts";

  // The tab lives in the URL so back, reload and shared links keep it.
  const changeTab = (next: SearchTab) => {
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    // Always explicit once chosen, so the automatic switch below never overrides a person's pick.
    params.set("tab", next);
    router.replace(`${pathname}?${params.toString()}`);
  };

  // A search with no matching posts but matching people opens the People tab. Only when the
  // address did not name a tab.
  const noPosts = () => {
    if (tabParam || !q.trim()) return;
    void fetchUsersSearchPage(q, 0, 1)
      .then((page) => {
        if (page.data.length > 0) changeTab("people");
      })
      .catch(() => {});
  };

  return <CaptionSearchFeed variant="search" queryFromUrl={q} tab={tab} onTabChange={changeTab} onNoPosts={noPosts} />;
}

function SearchFallback() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#f4f6f8] text-zinc-500 dark:bg-zinc-950">
      <Loader2 className="size-8 animate-spin text-zinc-400" />
      <span className="text-sm">Loading…</span>
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<SearchFallback />}>
      <SearchPageInner />
    </Suspense>
  );
}
