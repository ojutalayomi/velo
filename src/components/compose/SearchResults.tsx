"use client";

import { Loader2, SearchX, WifiOff } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { usePeopleSearch } from "@/hooks/usePeopleSearch";

import { PersonRowSkeleton, SectionLabel } from "./parts";

type Search = ReturnType<typeof usePeopleSearch>;

/**
 * What the search box turns into while there is something typed: the people found, or a
 * skeleton, a "nobody found" note, or a retry when the search failed.
 */
export default function SearchResults({
  search,
  query,
  renderPerson,
}: {
  search: Search;
  /** What the person typed, for the "nobody found" note. */
  query: string;
  renderPerson: (person: Search["results"][number]) => React.ReactNode;
}) {
  if (search.error) {
    return (
      <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
        <WifiOff className="size-10 text-muted-foreground" aria-hidden />
        <p className="text-sm text-muted-foreground">Couldn&apos;t search right now. Check your connection.</p>
        <Button variant="outline" className="rounded-full" onClick={search.retry}>
          Try again
        </Button>
      </div>
    );
  }
  if (search.loading && search.results.length === 0) {
    return (
      <div role="status" aria-label="Searching">
        {Array.from({ length: 5 }).map((_, i) => (
          <PersonRowSkeleton key={i} />
        ))}
      </div>
    );
  }
  if (search.empty) {
    return (
      <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
        <SearchX className="size-10 text-muted-foreground" aria-hidden />
        <p className="font-semibold text-foreground">No one found for “{query.trim()}”</p>
        <p className="text-sm text-muted-foreground">Check the spelling, or try their username.</p>
      </div>
    );
  }
  return (
    <>
      {search.results.length > 0 && <SectionLabel>People</SectionLabel>}
      <div className={search.loading ? "opacity-60 transition-opacity" : undefined}>
        {search.results.map((person) => renderPerson(person))}
      </div>
      {search.hasMore && (
        <div className="flex justify-center px-4 py-3">
          <Button
            variant="outline"
            className="rounded-full"
            disabled={search.loadingMore}
            onClick={() => void search.loadMore()}
          >
            {search.loadingMore && <Loader2 className="animate-spin" />}
            {search.loadingMore ? "Loading…" : "Show more"}
          </Button>
        </div>
      )}
    </>
  );
}
