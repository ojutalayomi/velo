import { createRoot } from "react-dom/client";

import { MiniPlayer } from "@/components/audio/MiniPlayer";
import { playTrack } from "@/lib/globalAudio";

// Five seconds of silence (8 kHz, 8-bit mono WAV), so the real audio element has something to play.
function silence(seconds) {
  const rate = 8000;
  const data = rate * seconds;
  const bytes = new Uint8Array(44 + data).fill(128);
  const view = new DataView(bytes.buffer);
  const text = (at, value) => [...value].forEach((char, i) => view.setUint8(at + i, char.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + data, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  text(36, "data");
  view.setUint32(40, data, true);
  return URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
}

createRoot(document.getElementById("root")).render(
  <div style={{ height: "300vh" }}>
    <MiniPlayer />
  </div>
);
playTrack({ id: "qa", src: silence(5), title: "A fairly long song title for the check.mp3" });
