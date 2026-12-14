/**
 * The browser permissions the app uses, asked for together once after sign-in. The rules are pure
 * (so they can be tested); the readers and requesters wrap the browser APIs and never throw.
 */

export type PermissionKind = "notifications" | "media" | "location";
export type PermissionState = "granted" | "prompt" | "denied" | "unsupported";
export type PermissionStates = Record<PermissionKind, PermissionState>;

export const PERMISSION_KINDS: PermissionKind[] = ["notifications", "media", "location"];

/** Fired to open the sheet again, e.g. from a settings page. */
export const OPEN_PERMISSIONS_EVENT = "velo:open-permissions";

export const permissionsAskedKey = (userId: string) => `velo:permissions-asked:${userId}`;

/** Ask only people who haven't been asked yet and still have something to allow. */
export function shouldAskPermissions(states: PermissionStates, alreadyAsked: boolean): boolean {
  return !alreadyAsked && PERMISSION_KINDS.some((kind) => states[kind] === "prompt");
}

/** Microphone and camera are one row: blocked if either is, allowed only when both are. */
export function combineMediaStates(mic: PermissionState, camera: PermissionState): PermissionState {
  if (mic === "unsupported" && camera === "unsupported") return "unsupported";
  if (mic === "denied" || camera === "denied") return "denied";
  if (mic === "granted" && camera === "granted") return "granted";
  return "prompt";
}

async function query(name: string): Promise<PermissionState> {
  try {
    if (!navigator.permissions?.query) return "prompt";
    const status = await navigator.permissions.query({ name: name as PermissionName });
    return status.state as PermissionState;
  } catch {
    return "prompt"; // e.g. Safari doesn't know microphone/camera: asking still works
  }
}

export async function readPermissionStates(): Promise<PermissionStates> {
  const notifications: PermissionState =
    typeof Notification === "undefined" || !("serviceWorker" in navigator)
      ? "unsupported"
      : Notification.permission === "default"
        ? "prompt"
        : Notification.permission;
  const media: PermissionState = navigator.mediaDevices && "getUserMedia" in navigator.mediaDevices
    ? combineMediaStates(await query("microphone"), await query("camera"))
    : "unsupported";
  const location: PermissionState = navigator.geolocation ? await query("geolocation") : "unsupported";
  return { notifications, media, location };
}

/** Ask for the microphone and camera, then let go of them straight away. */
export async function requestMedia(): Promise<void> {
  const attempts: MediaStreamConstraints[] = [{ audio: true, video: true }, { audio: true }];
  for (const constraints of attempts) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      stream.getTracks().forEach((track) => track.stop());
      return;
    } catch (error) {
      // No camera is fine: ask for the microphone alone. Anything else (denied, dismissed) ends it.
      if (!(error instanceof DOMException && error.name === "NotFoundError")) return;
    }
  }
}

export async function requestLocation(): Promise<void> {
  await new Promise<void>((resolve) => {
    if (!navigator.geolocation) return resolve();
    navigator.geolocation.getCurrentPosition(
      () => resolve(),
      () => resolve(),
      { timeout: 15000, maximumAge: Infinity }
    );
  });
}
