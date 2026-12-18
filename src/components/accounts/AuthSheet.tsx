import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * The panel that holds the form on a phone: rounded on top, overlapping the hero, safe-area aware.
 * The classes are `max-sm:` only, so the same element is a plain column on a tablet or desktop.
 */
export function AuthSheet({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "relative flex flex-1 flex-col gap-5 max-sm:-mt-6 max-sm:rounded-t-3xl max-sm:bg-background max-sm:px-5 max-sm:pb-[max(1.5rem,env(safe-area-inset-bottom))] max-sm:pt-7 max-sm:shadow-[0_-12px_40px_rgba(0,0,0,0.25)] max-sm:motion-safe:animate-[auth-sheet-in_0.3s_ease-out] max-sm:dark:bg-zinc-900",
        className
      )}
    >
      {children}
    </div>
  );
}
