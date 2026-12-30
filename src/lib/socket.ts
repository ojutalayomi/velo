import { io, Socket } from "socket.io-client";

const SOCKET_PATH = "/wxyrt";

/** Browser: `NEXT_PUBLIC_SOCKET_URL`. Server (API routes): prefer `SOCKET_SERVER_URL` so Vercel can point at your socket host without relying on public env only. */
export function getSocketServerUrl(): string {
  const raw =
    typeof window !== "undefined"
      ? process.env.NEXT_PUBLIC_SOCKET_URL
      : process.env.SOCKET_SERVER_URL || process.env.NEXT_PUBLIC_SOCKET_URL;
  const url = String(raw ?? "").trim().replace(/\/$/, "");
  if (!url || /^(https?|wss?):\/\//i.test(url)) return url;
  // socket.io-client only infers a missing scheme from `window.location`, which doesn't exist in
  // API routes, so a bare host ("my-app.koyeb.app") would fail to connect there.
  return `${/^(localhost|127\.0\.0\.1)(:|$)/.test(url) ? "http" : "https"}://${url}`;
}

// Initialize socket connection once (legacy; prefer `emitViaSocketServer` from API routes on serverless)
let socket: Socket | undefined;

export function getSocketInstance(userId: string) {
  const baseUrl = getSocketServerUrl();
  if (!socket) {
    socket = io(baseUrl, {
      path: SOCKET_PATH,
      transports: ["websocket", "polling"],
      query: { userId },
    });
  } else if (socket.io.opts?.query?.userId !== userId) {
    socket.io.opts.query = { userId };
    socket.disconnect().connect(); // Reconnect with new userId
  }
  return socket;
}

export type ServerEvent =
  | "follow"
  | "unfollow"
  | "followRequest"
  | "followRequestCancelled"
  | "followRequestAccepted"
  | "followRequestRejected"
  | "status:create"
  | "status:delete"
  | "status:view"
  | "status:like"
  | "addChat"
  | "chatMessage"
  | "chat:updated"
  | "chat:announce"
  | "chat:participantsAdded"
  | "chat:participantsRemoved"
  | "account:suspended";

export type EmitOptions = {
  connectTimeoutMs?: number;
  ackTimeoutMs?: number;
  /** Hard ceiling for the whole call, so a slow socket server cannot outlast the API route. */
  totalTimeoutMs?: number;
};

/**
 * For Next.js API routes (especially Vercel): open one dedicated connection, wait until
 * connected, emit each event in order waiting for its acknowledgement, then close. Fire-and-forget
 * `emit` on a cold client often never reaches the socket server because the serverless function
 * exits before the handshake completes.
 */
export async function emitSequenceViaSocketServer(
  userId: string,
  events: { event: ServerEvent; payload: Record<string, unknown> }[],
  options?: EmitOptions
): Promise<void> {
  const baseUrl = getSocketServerUrl();
  if (!baseUrl) {
    throw new Error("Missing SOCKET_SERVER_URL or NEXT_PUBLIC_SOCKET_URL");
  }
  // Vercel kills API routes at 10s, so every emit is bounded well below that by default.
  // Callers treat the socket as best-effort: a slow/cold socket server must not fail the request.
  const connectTimeoutMs = options?.connectTimeoutMs ?? 3_000;
  const ackTimeoutMs = options?.ackTimeoutMs ?? 3_000;
  const totalTimeoutMs = options?.totalTimeoutMs ?? 4_500;

  // These emits run in API routes that have already authenticated `userId`, so the route vouches
  // for them with a short token (the socket server may require one).
  const { signSocketToken } = await import("@/lib/socketTokenServer");
  const token = await signSocketToken(userId, 120);

  const client = io(baseUrl, {
    path: SOCKET_PATH,
    transports: ["websocket", "polling"],
    query: { userId },
    ...(token ? { auth: { token } } : {}),
    forceNew: true,
    autoConnect: true,
    withCredentials: true,
  });

  const close = () => {
    try {
      client.removeAllListeners();
      if (client.connected) client.disconnect();
      client.close();
    } catch {
      /* ignore */
    }
  };

  let deadline: ReturnType<typeof setTimeout> | undefined;

  const run = async () => {
    await new Promise<void>((resolve, reject) => {
      if (client.connected) {
        resolve();
        return;
      }
      const timer = setTimeout(() => {
        reject(new Error(`Socket connect timed out after ${connectTimeoutMs}ms`));
      }, connectTimeoutMs);
      const done = () => clearTimeout(timer);
      client.once("connect", () => {
        done();
        resolve();
      });
      client.once("connect_error", (err: Error) => {
        done();
        reject(err);
      });
    });

    for (const { event, payload } of events) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error(`Socket server ack for ${event} timed out after ${ackTimeoutMs}ms`));
        }, ackTimeoutMs);
        client.emit(event, payload, () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  };

  try {
    if (totalTimeoutMs === undefined) {
      await run();
    } else {
      await Promise.race([
        run(),
        new Promise<never>((_, reject) => {
          deadline = setTimeout(
            () => reject(new Error(`Socket emit exceeded ${totalTimeoutMs}ms`)),
            totalTimeoutMs
          );
        }),
      ]);
    }
  } finally {
    if (deadline) clearTimeout(deadline);
    close();
  }
}

export async function emitViaSocketServer(
  userId: string,
  event: ServerEvent,
  payload: Record<string, unknown>,
  options?: EmitOptions
): Promise<void> {
  await emitSequenceViaSocketServer(userId, [{ event, payload }], options);
}

/**
 * Asks the socket server to push an announcement change to connected users, over plain HTTPS.
 * Unlike `emitViaSocketServer` this needs no socket handshake and no fake user connection (which
 * would flip the sender's presence/last-seen). Resolves true only if the server accepted the call.
 */
export async function broadcastAnnouncementEvent(
  event: "publish" | "retire",
  id: string,
  options?: { timeoutMs?: number }
): Promise<boolean> {
  // The socket URL may be configured as ws(s)://, which fetch cannot use.
  const baseUrl = getSocketServerUrl().replace(/^ws(s?):\/\//i, "http$1://");
  const secret = process.env.SOCKET_BROADCAST_SECRET;
  if (!baseUrl || !secret) {
    throw new Error("Missing SOCKET_SERVER_URL/NEXT_PUBLIC_SOCKET_URL or SOCKET_BROADCAST_SECRET");
  }
  const res = await fetch(`${baseUrl}/api/announcements/broadcast`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
    body: JSON.stringify({ event, id }),
    signal: AbortSignal.timeout(options?.timeoutMs ?? 8000),
  });
  if (!res.ok) throw new Error(`Socket server responded ${res.status}`);
  return true;
}

/**
 * Tells the socket server to close the live connections of a user whose sessions were just ended
 * (all of them, one session's, or all but one session's).
 * Plain HTTPS with the shared secret, so it needs no socket handshake and does not touch the user's
 * presence. Best effort and never throws: the sessions are already gone, so nobody can reconnect.
 */
export async function closeUserSockets(
  userId: string,
  options?: {
    timeoutMs?: number;
    /** Close only the connections of this session (its `sessionKey`). */
    sid?: string;
    /** Close every connection except those of this session. */
    exceptSid?: string;
  }
): Promise<boolean> {
  try {
    const baseUrl = getSocketServerUrl().replace(/^ws(s?):\/\//i, "http$1://");
    const secret = process.env.SOCKET_BROADCAST_SECRET;
    if (!baseUrl || !secret) return false;
    const res = await fetch(`${baseUrl}/api/sessions/revoked`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
      body: JSON.stringify({ userId, ...(options?.sid ? { sid: options.sid } : {}), ...(options?.exceptSid ? { exceptSid: options.exceptSid } : {}) }),
      signal: AbortSignal.timeout(options?.timeoutMs ?? 5000),
    });
    return res.ok;
  } catch (error) {
    console.error("Could not close the user's sockets:", error);
    return false;
  }
}

/**
 * Asks the socket server to show a changed name, username or picture to everyone who shares a chat with
 * this person. Best effort and never throws: the change is saved, and a reload shows it anyway.
 */
export async function announceProfileUpdate(userId: string, options?: { timeoutMs?: number }): Promise<boolean> {
  try {
    const baseUrl = getSocketServerUrl().replace(/^ws(s?):\/\//i, "http$1://");
    const secret = process.env.SOCKET_BROADCAST_SECRET;
    if (!baseUrl || !secret) return false;
    const res = await fetch(`${baseUrl}/api/profiles/updated`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
      body: JSON.stringify({ userId }),
      signal: AbortSignal.timeout(options?.timeoutMs ?? 3000),
    });
    return res.ok;
  } catch (error) {
    console.error("Could not announce a profile change:", error);
    return false;
  }
}
