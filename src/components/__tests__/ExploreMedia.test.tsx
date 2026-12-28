import { act, fireEvent, render } from "@testing-library/react";

import { Media } from "@/components/Explore";

jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));

const VIDEO = "https://cdn.test/a.mp4";
const THUMB = "https://cdn.test/a-thumb.jpg";
let show: () => void;

beforeEach(() => {
  show = () => {
    throw new Error("nothing is waiting to come near the screen");
  };
  global.IntersectionObserver = class {
    constructor(cb: IntersectionObserverCallback) {
      show = () => act(() => cb([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
    }
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords = () => [];
  } as never;
});

describe("explore tile media", () => {
  it("shows a video's thumbnail and no video", () => {
    const { container } = render(<Media src={VIDEO} thumbnail={THUMB} />);
    expect(container.querySelector("img")).toHaveAttribute("src", THUMB);
    expect(show).toThrow();
    expect(container.querySelector("video")).toBeNull();
  });

  it("keeps the video tile when there is no thumbnail", () => {
    const { container } = render(<Media src={VIDEO} />);
    expect(container.querySelector("img")).toBeNull();
    show();
    expect(container.querySelector("video")).not.toBeNull();
  });

  it("goes back to the video tile when the thumbnail won't load", () => {
    const { container } = render(<Media src={VIDEO} thumbnail={THUMB} />);
    fireEvent.error(container.querySelector("img")!);
    show();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("video")).not.toBeNull();
  });

  it("shows a photo as itself", () => {
    const { container } = render(<Media src="https://cdn.test/p.jpg" thumbnail={THUMB} />);
    expect(container.querySelector("img")).toHaveAttribute("src", "https://cdn.test/p.jpg");
  });
});
