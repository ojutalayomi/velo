import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { AudioPlayer, audioNameFromUrl, isAudioUrl } from "@/components/audio/AudioPlayer";
import { resetGlobalAudio } from "@/lib/globalAudio";

const mockCacheMedia = jest.fn().mockResolvedValue(null);
jest.mock("@/lib/mediaCache", () => ({
  getCachedMediaUrl: jest.fn().mockResolvedValue(null),
  cacheMedia: (...args: unknown[]) => mockCacheMedia(...args),
}));

type FakeMedia = HTMLMediaElement & { _paused?: boolean };

beforeAll(() => {
  // jsdom doesn't play media; this stands in with the same events a browser fires.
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
  HTMLMediaElement.prototype.load = function () {};
  HTMLMediaElement.prototype.pause = function (this: FakeMedia) {
    if (this._paused === false) {
      this._paused = true;
      this.dispatchEvent(new Event("pause"));
    }
  };
});

beforeEach(() => {
  mockCacheMedia.mockClear();
  resetGlobalAudio();
});

describe("AudioPlayer", () => {
  it("plays and pauses", async () => {
    render(<AudioPlayer url="https://s3/a.mp3" name="a.mp3" />);
    await userEvent.click(screen.getByRole("button", { name: "Play audio" }));
    expect(screen.getByRole("button", { name: "Pause audio" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Pause audio" }));
    expect(screen.getByRole("button", { name: "Play audio" })).toBeInTheDocument();
  });

  it("starting one player pauses the one that was playing", async () => {
    render(
      <>
        <AudioPlayer variant="voice" url="https://s3/one.mp3" />
        <AudioPlayer variant="post" url="https://s3/two.mp3" name="two.mp3" />
      </>
    );
    await userEvent.click(screen.getByRole("button", { name: "Play voice note" }));
    expect(screen.getByRole("button", { name: "Pause voice note" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Play audio" }));
    expect(screen.getByRole("button", { name: "Play voice note" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pause audio" })).toBeInTheDocument();
  });

  it("saves an offline copy on first play, unless caching is off", async () => {
    const { unmount } = render(<AudioPlayer url="https://s3/a.mp3" />);
    await userEvent.click(screen.getByRole("button", { name: "Play audio" }));
    expect(mockCacheMedia).toHaveBeenCalledWith("https://s3/a.mp3", "audio");
    unmount();

    mockCacheMedia.mockClear();
    render(<AudioPlayer url="https://s3/secret.mp3" cache={false} />);
    await userEvent.click(screen.getByRole("button", { name: "Play audio" }));
    expect(mockCacheMedia).not.toHaveBeenCalled();
  });

  it("keeps playing after its player leaves the screen, and a new player picks it up", async () => {
    const { unmount } = render(<AudioPlayer url="https://s3/a.mp3" name="a.mp3" />);
    await userEvent.click(screen.getByRole("button", { name: "Play audio" }));
    unmount();
    render(<AudioPlayer url="https://s3/a.mp3" name="a.mp3" />);
    expect(screen.getByRole("button", { name: "Pause audio" })).toBeInTheDocument();
  });

  it("an ephemeral player stops when it goes away", async () => {
    const { unmount } = render(<AudioPlayer url="https://s3/s.mp3" ephemeral cache={false} />);
    await userEvent.click(screen.getByRole("button", { name: "Play audio" }));
    unmount();
    render(<AudioPlayer url="https://s3/s.mp3" ephemeral cache={false} />);
    expect(screen.getByRole("button", { name: "Play audio" })).toBeInTheDocument();
  });

  it("offers a download only when asked, and names the file", async () => {
    const onDownload = jest.fn();
    const { rerender } = render(<AudioPlayer url="https://s3/a.mp3" name="song.mp3" size={2048} />);
    expect(screen.queryByRole("button", { name: "Download audio" })).toBeNull();
    expect(screen.getByText("song.mp3")).toBeInTheDocument();
    rerender(<AudioPlayer url="https://s3/a.mp3" name="song.mp3" onDownload={onDownload} />);
    await userEvent.click(screen.getByRole("button", { name: "Download audio" }));
    expect(onDownload).toHaveBeenCalled();
  });
});

describe("audio links", () => {
  it("recognises audio by extension, ignoring the query", () => {
    for (const url of ["https://s3/a.mp3", "https://s3/a.M4A?x=1", "/x/a.wav#t", "a.flac", "b.ogg", "c.aac"]) {
      expect(isAudioUrl(url)).toBe(true);
    }
    for (const url of ["https://s3/a.png", "https://s3/a.mp4", "https://s3/mp3", "https://s3/a.mp3x"]) {
      expect(isAudioUrl(url)).toBe(false);
    }
  });

  it("names a file from its link", () => {
    expect(audioNameFromUrl("https://s3/1732800000000-my%20song.mp3?sig=1")).toBe("my song.mp3");
    expect(audioNameFromUrl("https://s3/")).toBe("Audio");
  });
});
