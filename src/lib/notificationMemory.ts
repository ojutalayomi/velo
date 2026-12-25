import type { NotificationGroup, NotificationTab } from "@/lib/types/type";

/**
 * The first page of each notifications tab as last seen, so opening the inbox again shows it at once
 * and refreshes behind it. In memory only, and only for the person it belongs to.
 */
let owner = "";
const tabs = new Map<NotificationTab, NotificationGroup[]>();

export function rememberNotifications(userId: string, tab: NotificationTab, groups: NotificationGroup[]) {
  if (!userId) return;
  if (owner !== userId) tabs.clear();
  owner = userId;
  tabs.set(tab, groups);
}

export const rememberedNotifications = (userId: string, tab: NotificationTab) =>
  userId && owner === userId ? tabs.get(tab) : undefined;

export function clearNotificationMemory() {
  owner = "";
  tabs.clear();
}
