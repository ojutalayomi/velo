import { cn } from "@/lib/utils";

/**
 * One post in a thread, with the line that ties it to its neighbours: down from its avatar to the
 * next post, and/or up into its avatar from the previous one. The lines sit in the avatar column of
 * `PostCard` (a 40px avatar after the card's side padding), so they meet the avatars exactly.
 *
 * `size="full"` is for the opened post, whose card has more padding than the ones in a list.
 */
export default function ThreadItem({
  children,
  lineAbove = false,
  lineBelow = false,
  size = "compact",
  className,
  ref,
}: {
  children: React.ReactNode;
  lineAbove?: boolean;
  lineBelow?: boolean;
  size?: "compact" | "full";
  className?: string;
  ref?: React.Ref<HTMLDivElement>;
}) {
  const line = "pointer-events-none absolute z-1 w-0.5 bg-gray-300 dark:bg-zinc-600 left-9 -ml-px sm:left-10";
  return (
    <div ref={ref} className={cn("relative", className)}>
      {lineAbove && (
        <span
          aria-hidden
          data-thread-line="above"
          className={cn(line, "top-0", size === "full" ? "h-[1.1rem] sm:h-[1.35rem]" : "h-3.5")}
        />
      )}
      {children}
      {lineBelow && (
        <span
          aria-hidden
          data-thread-line="below"
          className={cn(line, "bottom-0", size === "full" ? "top-[3.7rem] sm:top-[3.95rem]" : "top-[3.4rem]")}
        />
      )}
    </div>
  );
}
