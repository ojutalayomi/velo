import { clearChatCache } from "@/lib/chatCache";
import { clearSocketToken } from "@/lib/socketToken";
import { clearCachedUser } from "@/lib/userCache";
import { resetChatPersistence } from "@/redux/chatPersistence";

/** Waiting on storage must never hold up signing in. */
const RESET_TIMEOUT_MS = 1500;

/**
 * What this device forgets when someone signs in, before the app loads their chats.
 *
 * Signing out already clears these. Signing in again after a session simply ran out did not, so
 * the chat list was built from whatever the last session left behind: a saved copy of the chats,
 * a sync cursor that no longer matched it, the old socket token and the old saved profile. The
 * cure used to be to sign out and in again; this does the same for the next sign-in directly.
 *
 * Unsent messages (the outbox) are kept: they belong to the account that wrote them and are only
 * sent for it.
 */
export async function resetForSignIn(): Promise<void> {
  resetChatPersistence(); // stop the live writer before the cache is emptied
  clearSocketToken();
  clearCachedUser();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      clearChatCache(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, RESET_TIMEOUT_MS);
      }),
    ]);
  } catch {
    // The cache is only a cache: a failed wipe is not a reason to refuse a sign-in.
  } finally {
    clearTimeout(timer);
  }
}
