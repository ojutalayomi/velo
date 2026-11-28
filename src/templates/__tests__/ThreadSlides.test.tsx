import { render, screen } from "@testing-library/react";

import type { ClientPostSchema } from "@/lib/types/type";
import ThreadsSlide from "@/templates/ThreadSlides";

jest.mock("next/navigation", () => ({ useParams: () => ({}) }));
jest.mock("@/lib/mediaCache", () => ({ getCachedMediaUrl: jest.fn().mockResolvedValue(null), cacheMedia: jest.fn() }));
jest.mock("next/image", () => ({
  __esModule: true,
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}));

beforeAll(() => {
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(window, { ResizeObserver: Observer, IntersectionObserver: Observer });
  window.matchMedia =
    window.matchMedia ||
    ((query: string) =>
      ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) as unknown as MediaQueryList);
});

const post = (Image: string[]) => ({ PostID: "p1", Username: "ayo", Image }) as unknown as ClientPostSchema;

describe("ThreadsSlide audio", () => {
  it("shows an audio file as a player, not a video frame", () => {
    const { container } = render(<ThreadsSlide postData={post(["https://s3.amazonaws.com/post-s/1732800000000-song.mp3"])} />);
    expect(screen.getByRole("button", { name: "Play audio" })).toBeInTheDocument();
    expect(screen.getByText("song.mp3")).toBeInTheDocument();
    expect(container.querySelector("video")).toBeNull();
  });

  it("still shows pictures as pictures", () => {
    const { container } = render(<ThreadsSlide postData={post(["https://s3.amazonaws.com/post-s/pic.png"])} />);
    expect(container.querySelector("img")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Play audio" })).toBeNull();
  });

  it("mixes audio and pictures in one post", () => {
    render(<ThreadsSlide postData={post(["https://s3.amazonaws.com/post-s/pic.png", "https://s3.amazonaws.com/post-s/a.ogg"])} />);
    expect(screen.getByRole("button", { name: "Play audio" })).toBeInTheDocument();
  });
});
