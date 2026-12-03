"use client";

import { Loader2 } from "lucide-react";
import { Suspense } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { CaptionSearchFeed, type SearchTab } from "@/components/CaptionSearchFeed";

function SearchPageInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const q = searchParams?.get("q") ?? "";
  const tab: SearchTab = searchParams?.get("tab") === "people" ? "people" : "posts";

  // The tab lives in the URL so back, reload and shared links keep it.
  const changeTab = (next: SearchTab) => {
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    if (next === "people") params.set("tab", "people");
    else params.delete("tab");
    router.replace(`${pathname}?${params.toString()}`);
  };

  return <CaptionSearchFeed variant="search" queryFromUrl={q} tab={tab} onTabChange={changeTab} />;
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
