"use client";

import { useThemeColor } from "@/hooks/useThemeColor";

/** `useThemeColor` for places that can't call a hook (inside a condition). Renders nothing. */
export default function ThemeColor({ color }: { color: string }) {
  useThemeColor(color, 1);
  return null;
}
