import { render, screen } from "@testing-library/react";

import { PostGif } from "@/components/post/PostGif";

const gif = { provider: "klipy" as const, kind: "gifs" as const, slug: "cat", url: "https://static.klipy.com/cat.webp", title: "Cat", width: 320, height: 240 };

describe("PostGif", () => {
  it("shows a KLIPY GIF straight from KLIPY, with its credit", () => {
    render(<PostGif gif={gif} />);
    expect(screen.getByRole("img", { name: "Cat" })).toHaveAttribute("src", gif.url);
    expect(screen.getByText("GIF · KLIPY")).toBeInTheDocument();
  });

  it("shows a sticker without the badge", () => {
    render(<PostGif gif={{ ...gif, kind: "stickers", title: undefined }} />);
    expect(screen.getByRole("img", { name: "Sticker" })).toBeInTheDocument();
    expect(screen.queryByText("GIF · KLIPY")).toBeNull();
  });

  it("draws nothing for a link that isn't KLIPY's", () => {
    const { container } = render(<PostGif gif={{ ...gif, url: "https://evil.example.com/a.gif" }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
