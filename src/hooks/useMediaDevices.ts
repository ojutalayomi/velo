"use client";

import { useEffect, useState } from "react";

export interface MediaDeviceLists {
  cameras: MediaDeviceInfo[];
  speakers: MediaDeviceInfo[];
}

/** Cameras and speakers, kept current as devices are plugged in or removed. */
export function useMediaDevices(active: boolean): MediaDeviceLists {
  const [lists, setLists] = useState<MediaDeviceLists>({ cameras: [], speakers: [] });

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
            speakers: all.filter((d) => d.kind === "audiooutput"),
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
  }, [active]);

  return lists;
}

/** Speaker choice needs setSinkId, which Safari and iOS lack. */
export function canPickSpeaker(): boolean {
  return typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype;
}
