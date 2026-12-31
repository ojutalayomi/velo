"use client";
import { useEffect, useState } from "react";

import { AffiliateRow } from "@/components/AffiliateRow";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { AffiliatePerson } from "@/lib/types/user";

/** With this many people or more, a search box is quicker than reading the list. */
const SEARCH_FROM = 6;
const NOTE = "px-4 py-12 text-center text-sm text-gray-600 dark:text-gray-400";

/** The people a verified organization lists: on its profile's tab and on its own page. */
export function AffiliateList({ username, name }: { username: string; name?: string }) {
  const [people, setPeople] = useState<AffiliatePerson[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const org = name || `@${username}`;

  useEffect(() => {
    let alive = true;
    fetch(`/api/affiliation/people?username=${encodeURIComponent(username)}`)
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (!alive) return;
        if (res.ok) setPeople(json.data);
        else setError(json?.message || "Could not load this list.");
      })
      .catch(() => alive && setError("Could not load this list."));
    return () => {
      alive = false;
    };
  }, [username]);

  if (error) return <p className={NOTE}>{error}</p>;
  if (!people) {
    return (
      <div className="space-y-3 p-4" aria-busy="true">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-14 w-full rounded-2xl" />
        ))}
      </div>
    );
  }

  const wanted = query.trim().replace(/^@/, "").toLowerCase();
  const shown = wanted
    ? people.filter((p) => p.name.toLowerCase().includes(wanted) || p.username.toLowerCase().includes(wanted))
    : people;
  return (
    <>
      <p className="px-4 pt-3 text-sm text-gray-600 dark:text-gray-400">
        Everyone {org} has confirmed as an affiliate. If someone says they belong to {org} and isn&apos;t here, {org} hasn&apos;t
        confirmed it.
      </p>
      {people.length >= SEARCH_FROM && (
        <div className="px-4 pt-3">
          <Input
            type="search"
            aria-label="Search affiliates"
            placeholder="Search by name or username"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="max-sm:h-11 max-sm:text-base"
          />
        </div>
      )}
      {shown.length === 0 ? (
        <p className={NOTE}>{people.length === 0 ? "No one is listed yet." : `No affiliate matches "${query.trim()}".`}</p>
      ) : (
        <ul className="divide-y divide-gray-100 pb-20 dark:divide-gray-900">
          {shown.map((person) => (
            <AffiliateRow key={person._id} person={person} />
          ))}
        </ul>
      )}
    </>
  );
}
