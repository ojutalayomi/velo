import { useMemo, useReducer } from "react";
import { createRoot } from "react-dom/client";

import CallOverlay from "@/components/call/CallOverlay";
import { CallContext } from "@/components/call/callContext";
import { callReducer, initialCallState } from "@/lib/call/callState";

// A moving canvas per person, so every <video> plays a real stream with its own colour.
function feed(color) {
  const canvas = Object.assign(document.createElement("canvas"), { width: 480, height: 640 });
  const ctx = canvas.getContext("2d");
  let n = 0;
  const draw = () => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 480, 640);
    ctx.fillStyle = "white";
    ctx.fillRect(200, 280 + (n++ % 40), 80, 40);
  };
  draw();
  setInterval(draw, 60);
  const stream = canvas.captureStream(20);
  stream.color = color;
  return stream;
}

const group = new URLSearchParams(location.search).has("group");
const people = group ? { a: "Ada", b: "Bola", c: "Chidi" } : { a: "Ada" };
const colors = { a: "#1d4ed8", b: "#15803d", c: "#a16207" };
const remoteStreams = Object.fromEntries(Object.keys(people).map((id) => [id, feed(colors[id])]));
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
  const value = useMemo(
    () => ({
      state,
      localStream,
      remoteStreams,
      cameraId: "",
      outputId: "",
      endCall: () => dispatch({ type: "ended", reason: "hangup" }),
      toggleMute: () => dispatch({ type: "toggleMute" }),
      toggleCamera: () => dispatch({ type: "toggleCamera" }),
      setMinimized: (v) => dispatch({ type: "setMinimized", value: v }),
      focusFeed: (id) => dispatch({ type: "focusFeed", id }),
    }),
    [state]
  );
  return (
    <CallContext.Provider value={value}>
      <CallOverlay />
    </CallContext.Provider>
  );
}
createRoot(document.getElementById("root")).render(<App />);
