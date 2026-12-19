import { act, render } from "@testing-library/react";
import React from "react";

import { LazyVideo } from "@/components/Explore";

jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));

let callback: IntersectionObserverCallback;
const disconnect = jest.fn();

beforeEach(() => {
  disconnect.mockClear();
  global.IntersectionObserver = class {
    constructor(cb: IntersectionObserverCallback) {
      callback = cb;
    }
    observe() {}
    unobserve() {}
    disconnect = disconnect;
    takeRecords = () => [];
  } as never;
});

const setNear = (isIntersecting: boolean) =>
  act(() => callback([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver));

describe("LazyVideo", () => {
  it("only has a video element while its tile is near the screen", () => {
    const { container } = render(<LazyVideo src="https://cdn.test/a.mp4" />);
    expect(container.querySelector("video")).toBeNull();
    setNear(true);
    expect(container.querySelector("video")?.getAttribute("src")).toBe("https://cdn.test/a.mp4#t=0.001");
    setNear(false);
    expect(container.querySelector("video")).toBeNull();
  });

  it("stops observing when it goes away", () => {
    const { unmount } = render(<LazyVideo src="https://cdn.test/a.mp4" />);
    unmount();
    expect(disconnect).toHaveBeenCalled();
  });
});
