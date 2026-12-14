import { startAuthentication } from "@simplewebauthn/browser";

export type UnlockResult = { ok: true } | { ok: false; message: string; cancelled?: boolean };

/** Ask for the passkey and have the server check it. Never throws. */
export async function verifyWithPasskey(): Promise<UnlockResult> {
  try {
    const optRes = await fetch("/api/chat-lock/options", { method: "POST" });
    const options = await optRes.json().catch(() => ({}));
    if (!optRes.ok) return { ok: false, message: options.message || "Could not start verification" };

    const response = await startAuthentication({ optionsJSON: options });
    const res = await fetch("/api/chat-lock/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ response }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      return { ok: false, message: body?.message || "Verification failed" };
    }
    return { ok: true };
  } catch (error) {
    // Dismissing the browser's passkey prompt is not an error worth shouting about.
    const name = error instanceof Error ? error.name : "";
    if (name === "NotAllowedError" || name === "AbortError") {
      return { ok: false, message: "Cancelled", cancelled: true };
    }
    return { ok: false, message: error instanceof Error ? error.message : "Verification failed" };
  }
}
