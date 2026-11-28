import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { MiniPlayer } from "@/components/audio/MiniPlayer";
import { playTrack, resetGlobalAudio } from "@/lib/globalAudio";

type FakeMedia = HTMLMediaElement & { _paused?: boolean };

beforeAll(() => {
  Object.defineProperty(HTMLMediaElement.prototype, "paused", {
    configurable: true,
    get(this: FakeMedia) {
      return this._paused !== false;
    },
  });
  HTMLMediaElement.prototype.play = function (this: FakeMedia) {
    this._paused = false;
    this.dispatchEvent(new Event("play"));
    return Promise.resolve();
  };
  HTMLMediaElement.prototype.pause = function (this: FakeMedia) {
    if (this._paused === false) {
      this._paused = true;
      this.dispatchEvent(new Event("pause"));
    }
  };
  HTMLMediaElement.prototype.load = function () {};
});

beforeEach(() => resetGlobalAudio());

describe("MiniPlayer", () => {
  it("shows nothing until something plays", () => {
    render(<MiniPlayer />);
    expect(screen.queryByRole("region", { name: "Now playing" })).toBeNull();
  });

  it("shows what is playing, from anywhere, and controls it", async () => {
    render(<MiniPlayer />);
    act(() => playTrack({ id: "a", src: "https://s3/a.mp3", title: "My song.mp3" }));
    expect(screen.getByRole("region", { name: "Now playing" })).toHaveTextContent("My song.mp3");

    await userEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Close player" }));
    expect(screen.queryByRole("region", { name: "Now playing" })).toBeNull();
  });

  it("stays out of the way for view once and previews", () => {
    render(<MiniPlayer />);
    act(() => playTrack({ id: "secret", src: "https://s3/s.mp3", title: "Voice note", ephemeral: true }));
    expect(screen.queryByRole("region", { name: "Now playing" })).toBeNull();
  });
});
