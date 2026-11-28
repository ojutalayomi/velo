import {
  getAudioPlaying,
  getAudioTitle,
  isTrackLoaded,
  isTrackPlaying,
  playTrack,
  resetGlobalAudio,
  seekAudio,
  stopAudio,
  stopIfEphemeral,
  toggleAudio,
  trackTime,
} from "@/lib/globalAudio";

type FakeMedia = HTMLMediaElement & { _paused?: boolean };

// The element the store plays through; it is never on a page, so the test catches it when it plays.
let lastMedia: HTMLMediaElement | null = null;

const setActionHandler = jest.fn();
const sessionState: { metadata: unknown; playbackState: string } = { metadata: null, playbackState: "none" };

beforeAll(() => {
  Object.defineProperty(HTMLMediaElement.prototype, "paused", {
    configurable: true,
    get(this: FakeMedia) {
      return this._paused !== false;
    },
  });
  HTMLMediaElement.prototype.play = function (this: FakeMedia) {
    lastMedia = this;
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
  Object.defineProperty(navigator, "mediaSession", {
    configurable: true,
    value: Object.assign(sessionState, { setActionHandler, setPositionState: jest.fn() }),
  });
  (globalThis as unknown as { MediaMetadata: unknown }).MediaMetadata = class {
    constructor(public init: unknown) {}
  };
});

beforeEach(() => {
  resetGlobalAudio();
  sessionState.metadata = null;
  sessionState.playbackState = "none";
});

const track = (id: string, extra = {}) => ({ id, src: `https://s3/${id}.mp3`, title: `Song ${id}`, ...extra });

describe("global audio player", () => {
  it("plays one track at a time: a new one replaces the one playing", () => {
    playTrack(track("a"));
    expect(isTrackPlaying("a")).toBe(true);
    playTrack(track("b"));
    expect(isTrackLoaded("b")).toBe(true);
    expect(isTrackLoaded("a")).toBe(false);
    expect(isTrackPlaying("a")).toBe(false);
    expect(isTrackPlaying("b")).toBe(true);
  });

  it("keeps playing with no player on screen, and pauses and resumes from anywhere", () => {
    playTrack(track("a"));
    toggleAudio();
    expect(getAudioPlaying()).toBe(false);
    expect(isTrackLoaded("a")).toBe(true); // paused, not forgotten
    toggleAudio();
    expect(getAudioPlaying()).toBe(true);
  });

  it("resumes the same track instead of starting over", () => {
    playTrack(track("a"));
    seekAudio(42);
    toggleAudio();
    playTrack(track("a"));
    expect(trackTime("a")).toBe(42);
  });

  it("stop forgets the track", () => {
    playTrack(track("a"));
    stopAudio();
    expect(isTrackLoaded("a")).toBe(false);
    expect(getAudioPlaying()).toBe(false);
    expect(getAudioTitle()).toBe("");
  });

  it("an ephemeral track stops when its player goes, others don't", () => {
    playTrack(track("view-once", { ephemeral: true }));
    stopIfEphemeral("someone-else");
    expect(isTrackLoaded("view-once")).toBe(true);
    stopIfEphemeral("view-once");
    expect(isTrackLoaded("view-once")).toBe(false);

    playTrack(track("post"));
    stopIfEphemeral("post");
    expect(isTrackLoaded("post")).toBe(true);
  });

  it("tells the lock screen what is playing, except for ephemeral tracks", () => {
    playTrack(track("a"));
    expect((sessionState.metadata as { init: { title: string } }).init.title).toBe("Song a");
    expect(sessionState.playbackState).toBe("playing");
    expect(setActionHandler).toHaveBeenCalledWith("play", expect.any(Function));
    expect(setActionHandler).toHaveBeenCalledWith("seekto", expect.any(Function));
    toggleAudio();
    expect(sessionState.playbackState).toBe("paused");

    playTrack(track("secret", { ephemeral: true }));
    expect(sessionState.metadata).toBeNull();
    expect(getAudioTitle()).toBe("");
  });

  it("reports a file that can't be loaded and stops showing it as playing", () => {
    const onError = jest.fn();
    playTrack(track("bad", { onError }));
    lastMedia!.dispatchEvent(new Event("error"));
    expect(onError).toHaveBeenCalledTimes(1);
    expect(getAudioPlaying()).toBe(false);
  });
});
