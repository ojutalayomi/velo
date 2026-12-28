"use client";

import { useEffect, useState } from "react";

export interface MediaDeviceLists {
  cameras: MediaDeviceInfo[];
  /** Where the call's sound can go: see `audioOutputs`. */
  outputs: MediaDeviceInfo[];
}

/**
 * Cameras and sound outputs, kept current as devices are plugged in or removed. Browsers hide them until
 * the microphone or camera is allowed, so pass the `media` that arrives then to have them read again.
 */
export function useMediaDevices(active: boolean, media?: MediaStream | null): MediaDeviceLists {
  const [lists, setLists] = useState<MediaDeviceLists>({ cameras: [], outputs: [] });

  useEffect(() => {
    if (!active || !navigator.mediaDevices?.enumerateDevices) return;
    let stale = false;
    const refresh = () => {
      navigator.mediaDevices
        .enumerateDevices()
        .then((all) => {
          if (stale) return;
          setLists({
            cameras: all.filter((d) => d.kind === "videoinput"),
            outputs: audioOutputs(all, canPickSpeaker()),
          });
        })
        .catch(() => undefined); // leave the lists as they were
    };
    refresh();
    navigator.mediaDevices.addEventListener?.("devicechange", refresh);
    return () => {
      stale = true;
      navigator.mediaDevices.removeEventListener?.("devicechange", refresh);
    };
  }, [active, media]);

  return lists;
}

/**
 * Android's names for the places a call's sound can go. No Android browser lets a page choose the
 * speaker, but Chrome there lists these as microphones and moves the sound along with the one in use.
 */
const ANDROID_ROUTE = /speakerphone|earpiece|headset|bluetooth|usb/i;

/** The outputs to offer: real speakers where the page may pick one, else Android's routes (which are microphones). */
export function audioOutputs(all: MediaDeviceInfo[], pickSpeaker: boolean): MediaDeviceInfo[] {
  return pickSpeaker
    ? all.filter((d) => d.kind === "audiooutput")
    : all.filter((d) => d.kind === "audioinput" && ANDROID_ROUTE.test(d.label));
}

/** Whether the page can choose the speaker (`setSinkId`): desktop browsers and Safari 18.4+, never Android. */
export function canPickSpeaker(): boolean {
  return typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype;
}
