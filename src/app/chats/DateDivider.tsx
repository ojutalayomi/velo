const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

export const getDayKey = (timestamp: string) => dayKey(new Date(timestamp));

export const formatDayLabel = (timestamp: string, now: Date = new Date()) => {
  const date = new Date(timestamp);
  if (dayKey(date) === dayKey(now)) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (dayKey(date) === dayKey(yesterday)) return "Yesterday";
  const diffDays = (now.getTime() - date.getTime()) / 86_400_000;
  if (diffDays < 7) return date.toLocaleDateString("en-US", { weekday: "long" });
  return date.toLocaleDateString("en-US", {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() !== now.getFullYear() && { year: "numeric" }),
  });
};

/**
 * The label for one day. The list pins it to the top while that day's messages scroll past.
 * No backdrop-blur: re-blurring the messages under it on every scroll frame is very costly on phones.
 */
export const DayLabel = ({ timestamp }: { timestamp: string }) => (
  <div className="pointer-events-none flex justify-center px-2 py-3">
    <span className="rounded-full border border-gray-200/70 bg-white/95 px-3 py-1 text-xs font-medium text-gray-600 shadow-xs dark:border-zinc-700/70 dark:bg-zinc-800/95 dark:text-gray-300">
      {timestamp ? formatDayLabel(timestamp) : ""}
    </span>
  </div>
);
