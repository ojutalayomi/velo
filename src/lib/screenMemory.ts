import { clearScrollMemory } from "@/hooks/useScrollMemory";
import { clearNotificationMemory } from "@/lib/notificationMemory";
import { clearHandedOffPosts } from "@/lib/postHandoff";

/** Forgets what screens keep in memory to reopen quickly. Call when the session ends. */
export function clearScreenMemory() {
  clearScrollMemory();
  clearNotificationMemory();
  clearHandedOffPosts();
}
