import { act, fireEvent, render, screen } from "@testing-library/react";

import { SplashIntro } from "../SplashIntro";

beforeEach(() => {
  jest.useFakeTimers();
  sessionStorage.clear();
  document.documentElement.removeAttribute("data-splash");
});
afterEach(() => jest.useRealTimers());

const settle = () => act(() => void jest.advanceTimersByTime(20));

describe("SplashIntro", () => {
  it("renders nothing when this session already saw it", async () => {
    const { container } = render(<SplashIntro />);
    await settle();
    expect(container.querySelector("#splash-intro")).toBeNull();
  });

  it("plays, then removes itself and remembers", async () => {
    document.documentElement.setAttribute("data-splash", "1");
    const { container } = render(<SplashIntro />);
    await settle();
    expect(container.querySelector("img")?.getAttribute("src")).toContain("oyagist-logo-name-dark.svg");
    fireEvent.load(container.querySelector("img")!);
    await act(async () => void jest.advanceTimersByTime(3200));
    expect(container.querySelector("#splash-intro")).toBeNull();
    expect(sessionStorage.getItem("velo:splash-seen")).toBe("1");
    expect(document.documentElement.hasAttribute("data-splash")).toBe(false);
  });

  it("a tap skips it", async () => {
    document.documentElement.setAttribute("data-splash", "1");
    const { container } = render(<SplashIntro />);
    await settle();
    fireEvent.click(container.querySelector("#splash-intro")!);
    await act(async () => void jest.advanceTimersByTime(400));
    expect(container.querySelector("#splash-intro")).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
  });
});
