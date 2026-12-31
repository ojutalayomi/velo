/**
 * The badges a package can have: a shape and a colour, kept as "shape:colour". Client-safe.
 * The shapes differ, not only the colours, so they can be told apart without seeing colour.
 */
const SEAL =
  "M22.5 12.5c0-1.58-.875-2.95-2.148-3.6.154-.435.238-.905.238-1.4 0-2.21-1.71-3.998-3.818-3.998-.47 0-.92.084-1.336.25C14.818 2.415 13.51 1.5 12 1.5s-2.816.917-3.437 2.25c-.415-.165-.866-.25-1.336-.25-2.11 0-3.818 1.79-3.818 4 0 .494.083.964.237 1.4-1.272.65-2.147 2.018-2.147 3.6 0 1.495.782 2.798 1.942 3.486-.02.17-.032.34-.032.514 0 2.21 1.708 4 3.818 4 .47 0 .92-.086 1.335-.25.62 1.334 1.926 2.25 3.437 2.25 1.512 0 2.818-.916 3.437-2.25.415.163.865.248 1.336.248 2.11 0 3.818-1.79 3.818-4 0-.174-.012-.344-.033-.513 1.158-.687 1.943-1.99 1.943-3.484z";
const TICK =
  "M15.884 9.166l-4.334 6.5c-.145.217-.382.334-.625.334-.143 0-.288-.04-.416-.126l-.115-.094-2.415-2.415c-.293-.293-.293-.768 0-1.06s.768-.294 1.06 0l1.77 1.767 3.825-5.74c.23-.345.696-.436 1.04-.207.346.23.44.696.21 1.04z";
const STAR = "M12 7.1l1.62 3.28 3.61.52-2.61 2.55.61 3.6L12 15.35l-3.23 1.7.61-3.6-2.61-2.55 3.61-.52z";
const HEART =
  "M12 17l-.9-.8C8.2 13.6 6.8 12.3 6.8 10.6c0-1.4 1.1-2.4 2.4-2.4 1 0 2 .5 2.8 1.6.8-1.1 1.8-1.6 2.8-1.6 1.3 0 2.4 1 2.4 2.4 0 1.7-1.4 3-4.3 5.6z";
const SHIELD = "M12 1.5l9 3.2v6.6c0 5.3-3.7 9.4-9 11.2-5.3-1.8-9-5.9-9-11.2V4.7z";
const SQUARE = "M6.5 2h11A4.5 4.5 0 0 1 22 6.5v11a4.5 4.5 0 0 1-4.5 4.5h-11A4.5 4.5 0 0 1 2 17.5v-11A4.5 4.5 0 0 1 6.5 2z";

/** Drawn with the even-odd rule, so the second shape is cut out of the first. */
export const BADGE_ICONS = {
  tick: { label: "Tick", path: SEAL + TICK },
  star: { label: "Star", path: SEAL + STAR },
  heart: { label: "Heart", path: SEAL + HEART },
  shield: { label: "Shield", path: SHIELD + TICK },
  square: { label: "Square", path: SQUARE + TICK },
} as const;

export const BADGE_COLORS = {
  brand: { label: "OyaGist", className: "text-brand" },
  gold: { label: "Gold", className: "text-amber-500" },
  blue: { label: "Blue", className: "text-sky-500" },
  green: { label: "Green", className: "text-emerald-500" },
  purple: { label: "Purple", className: "text-violet-500" },
  gray: { label: "Gray", className: "text-slate-500" },
} as const;

export type BadgeIcon = keyof typeof BADGE_ICONS;
export type BadgeColor = keyof typeof BADGE_COLORS;

/** Verified by hand, or on a package that never chose one. */
export const DEFAULT_BADGE = "tick:brand";

export const badgeId = (icon: BadgeIcon, color: BadgeColor) => `${icon}:${color}`;

/** The parts of a badge, or null when it is not one we have. */
export function readBadge(value: unknown): { icon: BadgeIcon; color: BadgeColor } | null {
  if (typeof value !== "string") return null;
  const [icon, color, ...rest] = value.split(":");
  if (rest.length || !Object.hasOwn(BADGE_ICONS, icon) || !Object.hasOwn(BADGE_COLORS, color ?? "")) return null;
  return { icon: icon as BadgeIcon, color: color as BadgeColor };
}

export const MAX_BADGE_IDS = 50;
