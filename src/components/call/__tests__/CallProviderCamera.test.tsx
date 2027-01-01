import { act, render, screen } from "@testing-library/react";
import type { Socket } from "socket.io-client";

import { CallProvider } from "@/components/call/CallProvider";

/** A video call on a device whose camera can't be used. */
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("@/lib/toast", () => ({ toast: Object.assign(jest.fn(), { error: jest.fn() }) }));
jest.mock("@/lib/call/callAlerts", () => ({ callAlertsOn: () => false, loadCallAlerts: async () => {} }));
jest.mock("@/lib/call/callPeer", () => ({
  acquireLocalMedia: async () => new MediaStream(),
  getIceServers: async () => [],
  describeMediaError: () => ({ message: "No camera", permission: false }),
}));
jest.mock("@/components/call/CallOverlay", () => {
  const { useCall } = jest.requireActual("@/components/call/callContext");
  return function Fake() {
    const call = useCall();
    return (
      <>
        <p>{call.state.cameraOff ? "off" : "on"}</p>
        <button onClick={() => call.startPeopleCall({ callType: "video", people: [], withLink: true })}>start</button>
        <button onClick={call.toggleCamera}>camera</button>
        <button onClick={() => call.setMinimized(true)}>minimize</button>
        <button onClick={call.endCall}>end</button>
      </>
    );
  };
});

const track = (kind: string) => ({ kind, enabled: true, stop: jest.fn(), getSettings: () => ({ deviceId: kind }) });
type Track = ReturnType<typeof track>;
class FakeStream {
  constructor(private tracks: Track[] = [track("audio")]) {}
  getTracks = () => [...this.tracks];
  getAudioTracks = () => this.tracks.filter((t) => t.kind === "audio");
  getVideoTracks = () => this.tracks.filter((t) => t.kind === "video");
  addTrack = (t: Track) => void this.tracks.push(t);
  removeTrack = (t: Track) => void (this.tracks = this.tracks.filter((x) => x !== t));
}
const handlers = new Map<string, (data?: unknown) => void>();
const emit = jest.fn();
const socket = {
  connected: true,
  on: (event: string, handler: (data?: unknown) => void) => handlers.set(event, handler),
  off: jest.fn(),
  emit,
} as unknown as Socket;
const click = (name: string) => act(async () => screen.getByText(name).click());
const getUserMedia = jest.fn();

beforeEach(async () => {
  emit.mockClear();
  getUserMedia.mockReset();
  Object.assign(global, { MediaStream: FakeStream });
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
  render(<CallProvider socket={socket}>{null}</CallProvider>);
  await click("start");
  await act(async () => handlers.get("call:initiated")?.({ callId: "c" }));
});

it("starts with the camera off, tells the others, and opens it once it works", async () => {
  expect(screen.getByText("off")).toBeTruthy();
  expect(emit).toHaveBeenCalledWith("call:camera", { callId: "c", off: true });
  getUserMedia.mockRejectedValueOnce(new Error("none"));
  await click("camera");
  expect(screen.getByText("off")).toBeTruthy();

  const camera = track("video");
  getUserMedia.mockResolvedValue(new FakeStream([camera]));
  await click("camera");
  expect(screen.getByText("on")).toBeTruthy();
  expect(camera.enabled).toBe(true);
  expect(emit).toHaveBeenLastCalledWith("call:camera", { callId: "c", off: false });
  await click("camera"); // from here on it only goes dark
  expect(camera.enabled).toBe(false);
  expect(camera.stop).not.toHaveBeenCalled();
});

it("blocks pull to refresh for the whole call, also while minimized", async () => {
  const blocked = () => document.body.classList.contains("overscroll-y-none");
  expect(blocked()).toBe(true);
  await click("minimize");
  expect(blocked()).toBe(true);
  await click("end");
  expect(blocked()).toBe(false);
});
