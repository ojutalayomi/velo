"use client";

import { type RefObject, useEffect, useState } from "react";

import { useMediaDevices } from "@/hooks/useMediaDevices";
import { describeMediaError } from "@/lib/call/callPeer";

type Facing = "user" | "environment";
type State = { status: "starting" | "ready" } | { status: "error"; message: string };

const isTouch = () => Boolean(window.matchMedia?.("(pointer: coarse)")?.matches);

/** Runs the camera into `videoRef` for as long as the component using it is on screen. */
export function useCamera(videoRef: RefObject<HTMLVideoElement | null>) {
  // A phone starts with the back camera; a laptop only has the one facing you.
  const [source, setSource] = useState<{ facing: Facing; deviceId?: string }>(() => ({
    facing: isTouch() ? "environment" : "user",
  }));
  const [state, setState] = useState<State>({ status: "starting" });
  const [mirrored, setMirrored] = useState(false);
  const { cameras } = useMediaDevices(state.status === "ready");

  useEffect(() => {
    let stream: MediaStream | null = null;
    let left = false;
    const stop = () => stream?.getTracks().forEach((track) => track.stop());

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setState({ status: "error", message: "This browser can't open the camera here." });
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            ...(source.deviceId
              ? { deviceId: { exact: source.deviceId } }
              : { facingMode: { ideal: source.facing } }),
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
        });
        // Closed while the permission question was up: don't leave the camera light on.
        if (left) return stop();
        const [track] = stream.getVideoTracks();
        track?.addEventListener("ended", () => {
          if (!left) setState({ status: "error", message: "The camera stopped." });
        });
        const facing = track?.getSettings?.().facingMode;
        setMirrored(facing ? facing === "user" : source.facing === "user");
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => undefined); // autoplay covers it where play() is refused
        }
        if (!left) setState({ status: "ready" });
      } catch (error) {
        if (!left) setState({ status: "error", message: describeMediaError(error, "camera").message });
      }
    };
    void start();

    return () => {
      left = true;
      stop();
    };
  }, [source, videoRef]);

  const flip = () => {
    setState({ status: "starting" });
    setSource((current) => {
      const facing: Facing = current.facing === "user" ? "environment" : "user";
      if (isTouch()) return { facing };
      // Webcams have no front and back: go to the next one.
      const at = cameras.findIndex((camera) => camera.deviceId === current.deviceId);
      return { facing: "user", deviceId: cameras[(Math.max(at, 0) + 1) % cameras.length]?.deviceId };
    });
  };
  const retry = () => {
    setState({ status: "starting" });
    setSource((current) => ({ ...current }));
  };

  return { state, mirrored, flip, retry, canFlip: cameras.length > 1 };
}
