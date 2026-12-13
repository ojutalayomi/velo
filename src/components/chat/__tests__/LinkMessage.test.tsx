import { render, screen } from "@testing-library/react";

import { LinkMessage } from "@/components/chat/LinkMessage";

jest.mock("react-redux", () => ({
  useSelector: (fn: (s: unknown) => unknown) => fn({ chat: { conversations: [] } }),
}));

const origin = window.location.origin;
const reelLink = (id: string) => `${origin}/explore/reel?start=${id}`;

function mockPost(post: unknown, ok = true) {
  global.fetch = jest.fn().mockResolvedValue({ ok, status: ok ? 200 : 404, json: async () => ({ post }) }) as unknown as typeof fetch;
}

describe("LinkMessage for a reel", () => {
  it("shows who made it, the caption and a still of a photo, and opens the reel in the app", async () => {
    mockPost({
      NameOfPoster: "Ada",
      Username: "ada",
      Caption: "Sunset at the beach",
      Visibility: "everyone",
      Image: ["https://post-s.s3.us-east-1.amazonaws.com/a/photo.jpg"],
    });
    const { container } = render(<LinkMessage url={reelLink("r-photo")} own={false} />);

    expect(await screen.findByText("Ada (@ada)")).toBeInTheDocument();
    expect(screen.getByText("Sunset at the beach")).toBeInTheDocument();
    expect(screen.getByText("Watch reel")).toBeInTheDocument();
    expect(container.querySelector("img")).toHaveAttribute("src", "https://post-s.s3.us-east-1.amazonaws.com/a/photo.jpg");
    expect(screen.getByRole("link")).toHaveAttribute("href", "/explore/reel?start=r-photo");
  });

  it("uses the first frame of a video, without playing it", async () => {
    mockPost({
      NameOfPoster: "Ada",
      Username: "ada",
      Caption: "",
      Visibility: "everyone",
      Image: ["https://post-s.s3.us-east-1.amazonaws.com/a/clip.mp4"],
    });
    const { container } = render(<LinkMessage url={reelLink("r-video")} own />);

    await screen.findByText("Ada (@ada)");
    const video = container.querySelector("video");
    expect(video).toHaveAttribute("src", "https://post-s.s3.us-east-1.amazonaws.com/a/clip.mp4#t=0.1");
    expect(video).not.toHaveAttribute("autoplay");
    expect(container.querySelector("img")).toBeNull();
  });

  it("keeps the words and picture of a reel that is no longer public out of the card", async () => {
    mockPost({
      NameOfPoster: "Ada",
      Username: "ada",
      Caption: "just for friends",
      Visibility: "friends",
      Image: ["https://post-s.s3.us-east-1.amazonaws.com/a/photo.jpg"],
    });
    const { container } = render(<LinkMessage url={reelLink("r-private")} own={false} />);

    await screen.findByText("Ada (@ada)");
    expect(screen.queryByText("just for friends")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("video")).toBeNull();
  });

  it("still opens when the reel can't be read", async () => {
    mockPost(null, false);
    render(<LinkMessage url={reelLink("r-gone")} own={false} />);

    expect(await screen.findByText("Open in OyaGist")).toBeInTheDocument();
    expect(screen.getByText("Reel")).toBeInTheDocument();
    expect(screen.getByRole("link")).toHaveAttribute("href", "/explore/reel?start=r-gone");
  });
});
