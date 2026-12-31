import Link from "next/link";
import type { ReactNode } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Statuser } from "@/components/VerificationComponent";
import type { AffiliatePerson } from "@/lib/types/user";

/** A person or organization with buttons (or nothing) at the end. */
export function AffiliateRow({ person, note, children }: { person: AffiliatePerson; note?: string; children?: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-3 p-3">
      <Link href={`/${person.username}`} className="flex min-w-[14rem] flex-1 items-center gap-3">
        <Avatar className="size-11">
          <AvatarImage src={person.displayPicture} alt="" />
          <AvatarFallback>{(person.name || person.username).charAt(0).toUpperCase()}</AvatarFallback>
        </Avatar>
        <span className="min-w-0">
          <span className="flex items-center gap-1 font-semibold">
            <span className="truncate">{person.name || person.username}</span>
            {person.verified && <Statuser userId={person._id} className="shrink-0" />}
          </span>
          <span className="block truncate text-sm text-gray-500 dark:text-gray-400">
            @{person.username}
            {note && ` · ${note}`}
          </span>
        </span>
      </Link>
      {children && <span className="flex shrink-0 gap-2">{children}</span>}
    </li>
  );
}
