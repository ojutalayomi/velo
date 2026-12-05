import { render } from "@testing-library/react";

import ThreadItem from "@/components/ThreadItem";

const lines = (container: HTMLElement) =>
  [...container.querySelectorAll("[data-thread-line]")].map((el) => el.getAttribute("data-thread-line"));

describe("ThreadItem", () => {
  it("draws no line on its own", () => {
    const { container, getByText } = render(<ThreadItem>post</ThreadItem>);
    expect(getByText("post")).toBeInTheDocument();
    expect(lines(container)).toEqual([]);
  });

  it("draws the line down from the avatar, up into it, or both", () => {
    expect(lines(render(<ThreadItem lineBelow>a</ThreadItem>).container)).toEqual(["below"]);
    expect(lines(render(<ThreadItem lineAbove>a</ThreadItem>).container)).toEqual(["above"]);
    expect(lines(render(<ThreadItem lineAbove lineBelow>a</ThreadItem>).container)).toEqual(["above", "below"]);
  });

  it("hides the lines from assistive technology and passes its ref on", () => {
    const ref = jest.fn();
    const { container } = render(
      <ThreadItem ref={ref} lineBelow>
        a
      </ThreadItem>
    );
    expect(container.querySelector("[data-thread-line]")).toHaveAttribute("aria-hidden", "true");
    expect(ref).toHaveBeenCalledWith(expect.any(HTMLDivElement));
  });
});
