import { fireEvent, render, screen } from "@testing-library/react";

import { PostVideoPlayer } from "../PostVideoPlayer";

const props = { src: "v.mp4", inlinePlayback: true, hasDots: false, isTap: () => true, onRatio: () => {} };

beforeEach(() => {
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never;
  HTMLMediaElement.prototype.play = jest.fn().mockResolvedValue(undefined);
  HTMLMediaElement.prototype.pause = jest.fn();
});

describe("PostVideoPlayer", () => {
  it("shows the full controls, with speed choices", () => {
    render(<PostVideoPlayer {...props} />);
    expect(screen.getByLabelText("Seek video")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Playback speed 1x"));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "1.5x" }));
    expect(screen.getByLabelText("Playback speed 1.5x")).toBeTruthy();
  });

  it("keeps only play and mute in a grid tile", () => {
    render(<PostVideoPlayer {...props} compact />);
    expect(screen.queryByLabelText("Seek video")).toBeNull();
    expect(screen.getByLabelText("Unmute video")).toBeTruthy();
    expect(screen.getByLabelText("Play video")).toBeTruthy();
  });

  it("on a touch screen a tap shows the controls instead of playing", () => {
    const { container } = render(<PostVideoPlayer {...props} />);
    fireEvent.click(container.querySelector("video")!);
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
  });

  it("with a mouse a click plays", () => {
    window.matchMedia = ((q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} })) as never;
    const { container } = render(<PostVideoPlayer {...props} />);
    fireEvent.click(container.querySelector("video")!);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
  });

  it("reads the length even when Safari says Infinity, and seeks from the bar", () => {
    const { container } = render(<PostVideoPlayer {...props} />);
    const video = container.querySelector("video")!;
    Object.defineProperty(video, "duration", { configurable: true, value: Infinity });
    Object.defineProperty(video, "seekable", { configurable: true, value: { length: 1, end: () => 58 } });
    fireEvent.loadedMetadata(video);
    expect(screen.getByText("0:00 / 0:58")).toBeTruthy();
    const bar = screen.getByRole("slider", { name: "Seek video" });
    fireEvent.keyDown(bar, { key: "ArrowRight" });
    expect(video.currentTime).toBe(5);
  });
});
