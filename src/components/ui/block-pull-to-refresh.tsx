"use client";

import { useBlockPullToRefresh } from "@/hooks/useBlockPullToRefresh";

/**
 * Render this inside a sheet, dialog or other layer that exists only while it is open: pull-to-refresh
 * is off for as long as it is on screen, so dragging it down never reloads the page behind it. Put it
 * inside the popup, never next to it: the component that draws the popup renders even while closed.
 */
export function BlockPullToRefresh() {
  useBlockPullToRefresh();
  return null;
}
