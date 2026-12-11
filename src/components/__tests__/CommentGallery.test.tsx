import { fireEvent, render, screen } from "@testing-library/react";

import { CommentGallery } from "@/components/comments/CommentGallery";

const url = (name: string) => `https://post-s.s3.amazonaws.com/2026/12/11/abc/${name}`;

// next/image would route through the optimizer; here only what it was asked to show matters.
jest.mock("next/image", () => ({
  __esModule: true,
  default: ({
    src,
    alt,
    fill,
    ...rest
  }: { src: string; alt: string; fill?: boolean } & Record<string, unknown>) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} data-fill={fill ? "true" : undefined} {...rest} />
  ),
}));

describe("CommentGallery", () => {
  it("shows a photo that opens the original in a new tab", () => {
    render(<CommentGallery urls={[url("a.png")]} />);
    const link = screen.getByRole("link", { name: "Open photo" });
    expect(link).toHaveAttribute("href", url("a.png"));
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
    expect(link.querySelector("img")).toHaveAttribute("src", url("a.png"));
  });

  it("shows a video with controls that only loads its metadata until played", () => {
    render(<CommentGallery urls={[url("clip.mp4")]} />);
    const video = screen.getByLabelText("video") as HTMLVideoElement;
    expect(video).toHaveAttribute("src", url("clip.mp4"));
    expect(video.controls).toBe(true);
    expect(video).toHaveAttribute("preload", "metadata");
    expect(video).toHaveAttribute("playsinline");
  });

  it("numbers several items, photos and videos together, in the order they were attached", () => {
    render(<CommentGallery urls={[url("a.png"), url("b.mp4"), url("c.jpg")]} />);
    expect(screen.getByRole("link", { name: "Open photo 1 of 3" })).toBeInTheDocument();
    expect(screen.getByLabelText("video 2 of 3")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open photo 3 of 3" })).toBeInTheDocument();
  });

  it("lays out one item at its own shape and several as a grid of squares", () => {
    const { container, rerender } = render(<CommentGallery urls={[url("a.png")]} />);
    const group = () => screen.getByRole("group", { name: "Photos and videos" });
    expect(group()).not.toHaveClass("grid-cols-2");
    expect(container.querySelector("[style]")).toHaveStyle({ aspectRatio: String(4 / 3) });

    rerender(<CommentGallery urls={[url("a.png"), url("b.png")]} />);
    expect(group()).toHaveClass("grid-cols-2");
    expect(container.querySelectorAll(".aspect-square")).toHaveLength(2);
  });

  it("settles a lone photo to its real shape once it has loaded, within limits", () => {
    const { container } = render(<CommentGallery urls={[url("wide.png")]} />);
    const img = container.querySelector("img") as HTMLImageElement;
    Object.defineProperty(img, "naturalWidth", { value: 4000 });
    Object.defineProperty(img, "naturalHeight", { value: 1000 });
    fireEvent.load(img);
    // 4:1 is clamped to 1.91 so a panorama can't become a sliver.
    expect(container.querySelector("[style]")).toHaveStyle({ aspectRatio: "1.91" });
  });

  it("offers the original when the browser can't show a photo", () => {
    const { container } = render(<CommentGallery urls={[url("iphone.heic")]} />);
    fireEvent.error(container.querySelector("img") as HTMLImageElement);
    expect(container.querySelector("img")).toBeNull();
    const link = screen.getByRole("link", { name: /Can't show this photo here/ });
    expect(link).toHaveAttribute("href", url("iphone.heic"));
  });

  it("offers the original when the browser can't play a video", () => {
    render(<CommentGallery urls={[url("clip.mov")]} />);
    fireEvent.error(screen.getByLabelText("video"));
    expect(screen.getByRole("link", { name: /Can't show this video here/ })).toHaveAttribute(
      "href",
      url("clip.mov")
    );
  });

  it("draws nothing for a comment with no media, or with links it can't show", () => {
    const { container, rerender } = render(<CommentGallery urls={[]} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<CommentGallery urls={undefined} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<CommentGallery urls={[url("song.mp3"), "http://insecure.example/a.png"]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
