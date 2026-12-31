"use client";
import { useEffect, useState } from "react";

import { AffiliateRow } from "@/components/AffiliateRow";
import { SettingsHeader } from "@/components/settings/SettingsUI";
import { Skeleton } from "@/components/ui/skeleton";
import type { AffiliatePerson } from "@/lib/types/user";

/** The people a verified organization lists. */
export default function AffiliatesClient({ username }: { username: string }) {
  const [people, setPeople] = useState<AffiliatePerson[] | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  return (
    <div className="h-screen max-h-screen w-full overflow-auto">
      <SettingsHeader title="Affiliates" backTo={`/${username}`} />
      <p className="px-4 pt-3 text-sm text-gray-600 dark:text-gray-400">
        People @{username} says belong to it. This is not a verified badge.
      </p>
      {error || people?.length === 0 ? (
        <p className="px-4 py-12 text-center text-sm text-gray-600 dark:text-gray-400">{error ?? "No one is listed yet."}</p>
      ) : people ? (
        <ul className="divide-y divide-gray-100 pb-20 dark:divide-gray-900">
          {people.map((person) => (
            <AffiliateRow key={person._id} person={person} />
          ))}
        </ul>
      ) : (
        <div className="space-y-3 p-4" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-14 w-full rounded-2xl" />
          ))}
        </div>
      )}
    </div>
  );
}
