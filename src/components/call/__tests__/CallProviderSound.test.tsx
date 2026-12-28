import { act, render, screen } from "@testing-library/react";
import type { Socket } from "socket.io-client";

import { CallProvider } from "@/components/call/CallProvider";
import { openMicrophone } from "@/lib/call/callPeer";

/** A browser that can't choose a speaker (Android): the sound follows the microphone. */
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("@/lib/toast", () => ({ toast: Object.assign(jest.fn(), { error: jest.fn() }) }));
jest.mock("@/lib/call/callAlerts", () => ({ callAlertsOn: () => false, loadCallAlerts: async () => {} }));
const replaceTrack = jest.fn(async () => {});
jest.mock("@/lib/call/callPeer", () => ({
  acquireLocalMedia: async () => new MediaStream(),
  getIceServers: async () => [],
  openMicrophone: jest.fn(),
  PeerLink: class {
    replaceTrack = replaceTrack;
    createOffer = async () => {};
    close() {}
  },
}));
jest.mock("@/components/call/CallOverlay", () => {
  const { useCall } = jest.requireActual("@/components/call/callContext");
  return function Fake() {
    const call = useCall();
    return (
      <>
        <p>{call.outputId}</p>
        <button onClick={() => call.startPeopleCall({ callType: "audio", people: [], withLink: true })}>start</button>
        <button onClick={call.toggleMute}>mute</button>
        <button onClick={() => call.setOutputDevice("spk")}>speaker</button>
      </>
    );
  };
});

const track = (id: string) => ({ kind: "audio", enabled: true, stop: jest.fn(), getSettings: () => ({ deviceId: id }) });
type Track = ReturnType<typeof track>;
let first: Track;
class FakeStream {
  constructor(private tracks: Track[] = [first]) {}
  getTracks = () => [...this.tracks];
  getAudioTracks = () => [...this.tracks];
  getVideoTracks = () => [];
  addTrack = (t: Track) => void this.tracks.push(t);
  removeTrack = (t: Track) => void (this.tracks = this.tracks.filter((x) => x !== t));
}
const handlers = new Map<string, (data?: unknown) => void>();
const socket = {
  connected: true,
  on: (event: string, handler: (data?: unknown) => void) => handlers.set(event, handler),
  off: jest.fn(),
  emit: jest.fn(),
} as unknown as Socket;
const click = (name: string) => act(async () => screen.getByText(name).click());

beforeEach(async () => {
  first = track("ear");
  replaceTrack.mockClear();
  (openMicrophone as jest.Mock).mockReset();
  Object.assign(global, { MediaStream: FakeStream });
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: jest.fn() }, configurable: true });
  render(<CallProvider socket={socket}>{null}</CallProvider>);
  await click("start");
  await act(async () => handlers.get("call:initiated")?.({ callId: "c" }));
});

it("moves the sound by switching the microphone, and stays muted", async () => {
  const speaker = track("spk");
  (openMicrophone as jest.Mock).mockResolvedValue(speaker);
  expect(screen.getByText("ear")).toBeTruthy();
  await click("mute");
  await click("speaker");
  expect(openMicrophone).toHaveBeenCalledWith("spk");
  expect(first.stop).toHaveBeenCalled();
  expect(speaker.enabled).toBe(false);
  expect(screen.getByText("spk")).toBeTruthy();
});

it("keeps a working microphone when the chosen one can't be opened", async () => {
  const back = track("ear");
  (openMicrophone as jest.Mock).mockRejectedValueOnce(new Error("busy")).mockResolvedValue(back);
  await click("speaker");
  expect(openMicrophone).toHaveBeenLastCalledWith("ear");
  expect(back.enabled).toBe(true);
  expect(screen.getByText("ear")).toBeTruthy();
});

it("opens one microphone when tapped twice", async () => {
  let open: (t: Track) => void = () => {};
  (openMicrophone as jest.Mock).mockReturnValue(new Promise((resolve) => (open = resolve)));
  await click("speaker");
  await click("speaker");
  await act(async () => open(track("spk")));
  expect(openMicrophone).toHaveBeenCalledTimes(1);
  expect(screen.getByText("spk")).toBeTruthy();
});
