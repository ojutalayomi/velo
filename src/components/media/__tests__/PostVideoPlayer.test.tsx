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
});
