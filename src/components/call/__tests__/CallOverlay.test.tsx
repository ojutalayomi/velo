import { act, fireEvent, render, screen } from "@testing-library/react";
import { useReducer } from "react";

import CallOverlay from "@/components/call/CallOverlay";
import { CallContext, type CallContextValue } from "@/components/call/callContext";
import { callReducer, initialCallState, type CallAction, type CallState } from "@/lib/call/callState";

const stream = (name: string) =>
  ({ name, getVideoTracks: () => [{}] }) as unknown as MediaStream;
const self = stream("self");
const ada = stream("ada");
const bola = stream("bola");
let dispatch: (action: CallAction) => void;
const endCall = jest.fn();

const person = (name: string) => ({ name, connected: true });

function Harness({ initial, remote }: { initial: Partial<CallState>; remote: Record<string, MediaStream> }) {
  const [state, send] = useReducer(callReducer, { ...initialCallState, ...initial });
  // eslint-disable-next-line react-hooks/globals -- lets a test send server events
  dispatch = send;
  const value = {
    state,
    localStream: state.call?.callType === "video" ? self : null,
    remoteStreams: remote,
    endCall,
    setMinimized: (v: boolean) => send({ type: "setMinimized", value: v }),
    focusFeed: (id: string | null) => send({ type: "focusFeed", id }),
    cameraId: "",
    outputId: "",
  } as unknown as CallContextValue;
  return (
    <CallContext.Provider value={value}>
      <CallOverlay />
    </CallContext.Provider>
  );
}

const show = (chatType: "DM" | "Group", callType: "audio" | "video", participants: CallState["participants"], remote: Record<string, MediaStream>) =>
  render(
    <Harness
      initial={{
        status: "connected",
        connectedAt: Date.now(),
        call: { callId: "c", roomId: "r", chatType, callType, direction: "outgoing", peer: { name: "Room" } },
        participants,
      }}
      remote={remote}
    />
  );
const videos = () =>
  [...document.querySelectorAll("video")].map((v) => (v.srcObject as unknown as { name: string }).name);

beforeAll(() => {
  window.HTMLMediaElement.prototype.play = () => Promise.resolve();
});
beforeEach(() => {
  localStorage.clear();
  endCall.mockClear();
});

it("swaps the two feeds of a one-to-one call, and back", () => {
  show("DM", "video", { a: person("Ada") }, { a: ada });
  expect(videos()).toEqual(["ada", "self"]); // main picture first, corner second
  fireEvent.click(screen.getByRole("button", { name: "Focus on your video" }));
  expect(videos()).toEqual(["self", "ada"]);
  fireEvent.click(screen.getByRole("button", { name: "Focus on Ada" }));
  expect(videos()).toEqual(["ada", "self"]);
});

it("focuses anyone in a group, returns to the grid, and drops the focus when they leave", () => {
  show("Group", "video", { a: person("Ada"), b: person("Bola") }, { a: ada, b: bola });
  fireEvent.click(screen.getByRole("button", { name: "Focus on Bola" }));
  expect(videos()).toEqual(["bola", "ada", "self"]);
  fireEvent.click(screen.getByRole("button", { name: "Focus on your video" }));
  expect(videos()).toEqual(["self", "ada", "bola"]);
  fireEvent.click(screen.getByRole("button", { name: "Show everyone" }));
  expect(videos()).toEqual(["ada", "bola", "self"]);

  fireEvent.click(screen.getByRole("button", { name: "Focus on Bola" }));
  act(() => dispatch({ type: "peerLeft", userId: "b" }));
  expect(screen.queryByRole("button", { name: "Show everyone" })).toBeNull();
  expect(videos()).toEqual(["ada", "self"]);
});

it("keeps showing the focused feed when minimized", () => {
  show("Group", "video", { a: person("Ada"), b: person("Bola") }, { a: ada, b: bola });
  fireEvent.click(screen.getByRole("button", { name: "Focus on Bola" }));
  fireEvent.click(screen.getByRole("button", { name: "Minimize call" }));
  expect(videos()).toEqual(["bola"]);
  expect(document.querySelectorAll("audio")).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "End call" }));
  expect(endCall).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Return to call" }));
  expect(videos()).toEqual(["bola", "ada", "self"]);
});

it("shows the other person by default when minimized", () => {
  show("DM", "video", { a: person("Ada") }, { a: ada });
  fireEvent.click(screen.getByRole("button", { name: "Minimize call" }));
  expect(videos()).toEqual(["ada"]);
});

it("leaves voice calls without feeds to focus or show", () => {
  show("Group", "audio", { a: person("Ada") }, { a: ada });
  expect(screen.queryByRole("button", { name: /Focus on/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Minimize call" }));
  expect(videos()).toEqual([]);
  expect(screen.getByRole("button", { name: "Return to call" })).toBeTruthy();
});

it("shows the avatar instead of a black picture while someone's camera is off", () => {
  show("DM", "video", { a: person("Ada") }, { a: ada });
  act(() => dispatch({ type: "peerCamera", userId: "a", off: true }));
  expect(videos()).toEqual(["self"]);
  fireEvent.click(screen.getByRole("button", { name: "Minimize call" }));
  expect(videos()).toEqual([]);
  expect(screen.getByText("AD")).toBeTruthy();
  act(() => dispatch({ type: "peerCamera", userId: "a", off: false }));
  expect(videos()).toEqual(["ada"]);
});
