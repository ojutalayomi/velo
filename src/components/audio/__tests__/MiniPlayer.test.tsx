import { act, fireEvent, render, screen } from "@testing-library/react";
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

// jsdom has no PointerEvent and no layout: a pointer event that carries its coordinates, and a box
// for the player at left 50, top 10, 300 x 80 on a 400 x 800 screen.
class FakePointerEvent extends MouseEvent {
  pointerId: number;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 1;
  }
}
// Lays the player out the way the browser would: where its inline left/top put it, 56px round when
// minimised and otherwise 300 x 80 (starting at left 50, top 10).
function boxOf(el: HTMLElement) {
  const small = el.className.includes("size-14");
  const width = small ? 56 : 300;
  const height = small ? 56 : 80;
  const left = el.style.left ? parseFloat(el.style.left) : 50;
  const top = el.style.top ? parseFloat(el.style.top) : 10;
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
}

beforeAll(() => {
  window.PointerEvent = FakePointerEvent as unknown as typeof PointerEvent;
  jest
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockImplementation(function (this: HTMLElement) {
      return boxOf(this);
    });
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 400 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
});

beforeEach(() => {
  resetGlobalAudio();
  localStorage.clear();
});

const region = () => screen.getByRole("region", { name: "Now playing" });
const startPlaying = () => {
  render(<MiniPlayer />);
  act(() => playTrack({ id: "a", src: "https://s3/a.mp3", title: "My song.mp3", }));
};
const drag = (el: Element, from: [number, number], to: [number, number]) => {
  fireEvent.pointerDown(el, { clientX: from[0], clientY: from[1], button: 0 });
  fireEvent.pointerMove(el, { clientX: to[0], clientY: to[1], buttons: 1 });
  fireEvent.pointerUp(el, { clientX: to[0], clientY: to[1] });
};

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

  describe("dragging", () => {
    it("starts in its default place, until it is moved", () => {
      startPlaying();
      expect(region().style.left).toBe("");
    });

    it("can be dragged by its body to anywhere on screen", () => {
      startPlaying();
      drag(screen.getByText("My song.mp3"), [100, 40], [130, 200]);
      expect(region().style.left).toBe("80px"); // 50 + 30
      expect(region().style.top).toBe("170px"); // 10 + 160
    });

    it("can't be dragged off the screen", () => {
      startPlaying();
      drag(screen.getByText("My song.mp3"), [100, 40], [900, 5000]);
      expect(region().style.left).toBe("92px"); // 400 - 300 - 8
      expect(region().style.top).toBe("712px"); // 800 - 80 - 8
      drag(screen.getByText("My song.mp3"), [100, 40], [-900, -5000]);
      expect(region().style.left).toBe("8px");
      expect(region().style.top).toBe("8px");
    });

    it("keeps following a quick flick that leaves the player before its first move arrives", () => {
      startPlaying();
      fireEvent.pointerDown(screen.getByText("My song.mp3"), { clientX: 100, clientY: 40, button: 0 });
      // The pointer is already elsewhere on the page by the first move, so the events don't hit the player.
      fireEvent.pointerMove(document.body, { clientX: 220, clientY: 300, buttons: 1 });
      fireEvent.pointerUp(document.body, { clientX: 220, clientY: 300 });
      expect(region().style.left).toBe("92px"); // 50 + 120 = 170, kept inside: 400 - 300 - 8
      expect(region().style.top).toBe("270px"); // 10 + 260
    });

    it("ends the drag when the release was missed, so it doesn't follow the pointer around", () => {
      startPlaying();
      fireEvent.pointerDown(screen.getByText("My song.mp3"), { clientX: 100, clientY: 40, button: 0 });
      fireEvent.pointerMove(document.body, { clientX: 100, clientY: 140, buttons: 1 });
      expect(region().style.top).toBe("110px");
      // No pointerup ever came; the next move has no button held.
      fireEvent.pointerMove(document.body, { clientX: 100, clientY: 600, buttons: 0 });
      expect(region().style.top).toBe("110px");
      fireEvent.pointerMove(document.body, { clientX: 100, clientY: 700, buttons: 1 });
      expect(region().style.top).toBe("110px");
    });

    it("treats a small wobble as a tap, not a move", () => {
      startPlaying();
      drag(screen.getByText("My song.mp3"), [100, 40], [102, 41]);
      expect(region().style.left).toBe("");
    });

    it("doesn't start a drag from the buttons or the seek bar", () => {
      startPlaying();
      drag(screen.getByRole("button", { name: "Pause" }), [100, 40], [200, 300]);
      drag(screen.getByRole("slider", { name: "Seek now playing" }), [100, 70], [200, 300]);
      expect(region().style.left).toBe("");
    });

    it("can be grabbed by its grip", () => {
      startPlaying();
      drag(screen.getByRole("button", { name: "Move player" }), [60, 40], [90, 90]);
      expect(region().style.left).toBe("80px");
      expect(region().style.top).toBe("60px");
    });

    it("remembers where it was left, also after the page is reloaded", () => {
      startPlaying();
      drag(screen.getByText("My song.mp3"), [100, 40], [130, 200]);
      expect(JSON.parse(localStorage.getItem("velo:miniplayer-position")!)).toEqual({ x: 80, y: 170 });

      resetGlobalAudio();
      document.body.innerHTML = "";
      startPlaying();
      expect(region().style.left).toBe("80px");
      expect(region().style.top).toBe("170px");
    });

    it("ignores a saved position that isn't one", () => {
      localStorage.setItem("velo:miniplayer-position", "garbage");
      startPlaying();
      expect(region().style.left).toBe("");
    });

    it("moves with the arrow keys from the grip, further with Shift, and leaves other keys alone", () => {
      startPlaying();
      const grip = screen.getByRole("button", { name: "Move player" });
      fireEvent.keyDown(grip, { key: "ArrowRight" });
      expect(region().style.left).toBe("66px");
      fireEvent.keyDown(grip, { key: "ArrowDown", shiftKey: true });
      expect(region().style.top).toBe("74px");
      fireEvent.keyDown(grip, { key: "a" });
      expect(region().style.left).toBe("66px");
    });
  });

  describe("minimising", () => {
    it("shrinks to a round play button that still controls the audio, and expands again", async () => {
      startPlaying();
      await userEvent.click(screen.getByRole("button", { name: "Minimise player" }));
      expect(screen.queryByRole("slider")).toBeNull();
      expect(screen.queryByRole("button", { name: "Close player" })).toBeNull();

      await userEvent.click(screen.getByRole("button", { name: "Pause" }));
      expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: "Expand player" }));
      expect(screen.getByRole("slider", { name: "Seek now playing" })).toBeInTheDocument();
      expect(region()).toHaveTextContent("My song.mp3");
    });

    it("remembers being minimised", async () => {
      startPlaying();
      await userEvent.click(screen.getByRole("button", { name: "Minimise player" }));
      expect(localStorage.getItem("velo:miniplayer-collapsed")).toBe("1");

      resetGlobalAudio();
      document.body.innerHTML = "";
      startPlaying();
      expect(screen.getByRole("button", { name: "Expand player" })).toBeInTheDocument();
    });

    it("can be dragged by its play button, and a tap on it still plays or pauses", async () => {
      localStorage.setItem("velo:miniplayer-collapsed", "1");
      startPlaying();
      drag(screen.getByRole("button", { name: "Pause" }), [80, 40], [140, 140]);
      expect(region().style.left).toBe("110px");
      expect(region().style.top).toBe("110px");
      // The drag didn't toggle it: it is still playing.
      expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: "Pause" }));
      expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
    });
  });
});
