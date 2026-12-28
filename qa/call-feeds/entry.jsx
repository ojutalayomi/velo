import { useMemo, useReducer, useState } from "react";
import { createRoot } from "react-dom/client";

import CallOverlay from "@/components/call/CallOverlay";
import { CallContext } from "@/components/call/callContext";
import { callReducer, initialCallState } from "@/lib/call/callState";

// A moving canvas per person, so every <video> plays a real stream with its own colour.
function feed(color, [width, height] = [480, 640]) {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const ctx = canvas.getContext("2d");
  let n = 0;
  const draw = () => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "white";
    ctx.fillRect(200, 280 + (n++ % 40), 80, 40);
  };
  draw();
  setInterval(draw, 60);
  const stream = canvas.captureStream(20);
  stream.color = color;
  return stream;
}

// Several cameras and speakers, so every control shows; `?android` lists sound routes as microphones.
const android = new URLSearchParams(location.search).has("android");
if (android) delete HTMLMediaElement.prototype.setSinkId;
else HTMLMediaElement.prototype.setSinkId = async function (id) { window.sinks = [...(window.sinks ?? []), id]; };
const device = (kind, deviceId, label) => ({ kind, deviceId, label });
Object.defineProperty(navigator, "mediaDevices", {
  value: {
    enumerateDevices: async () => [
      device("videoinput", "front", "Front camera"),
      device("videoinput", "back", "Back camera"),
      ...(android
        ? [device("audioinput", "default", "Default"), device("audioinput", "spk", "Speakerphone"), device("audioinput", "ear", "Headset earpiece")]
        : [device("audiooutput", "default", "Default"), device("audiooutput", "hp", "Headphones")]),
    ],
    addEventListener() {},
    removeEventListener() {},
  },
});

const group = new URLSearchParams(location.search).has("group");
const people = group ? { a: "Ada", b: "Bola", c: "Chidi" } : { a: "Ada" };
const colors = { a: "#1d4ed8", b: "#15803d", c: "#a16207" };
// `?landscape`: the others are on computers.
const shape = new URLSearchParams(location.search).has("landscape") ? [1280, 720] : undefined;
const remoteStreams = Object.fromEntries(Object.keys(people).map((id) => [id, feed(colors[id], shape)]));
const localStream = feed("#be123c");

const start = {
  ...initialCallState,
  status: "connected",
  connectedAt: Date.now(),
  call: {
    callId: "qa",
    roomId: "qa",
    chatType: group ? "Group" : "DM",
    callType: "video",
    direction: "outgoing",
    peer: { name: group ? "Weekend plans" : "Ada" },
  },
  participants: Object.fromEntries(
    Object.entries(people).map(([id, name]) => [id, { name, connected: true }])
  ),
};

function App() {
  const [state, dispatch] = useReducer(callReducer, start);
  const [outputId, setOutputDevice] = useState("");
  const value = useMemo(
    () => ({
      state,
      localStream,
      remoteStreams,
      cameraId: "",
      outputId,
      setOutputDevice,
      onOutputError: () => setOutputDevice(""),
      endCall: () => dispatch({ type: "ended", reason: "hangup" }),
      toggleMute: () => dispatch({ type: "toggleMute" }),
      toggleCamera: () => dispatch({ type: "toggleCamera" }),
      setMinimized: (v) => dispatch({ type: "setMinimized", value: v }),
      focusFeed: (id) => dispatch({ type: "focusFeed", id }),
    }),
    [state, outputId]
  );
  return (
    <CallContext.Provider value={value}>
      <CallOverlay />
    </CallContext.Provider>
  );
}
createRoot(document.getElementById("root")).render(<App />);
