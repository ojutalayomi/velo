import { render, screen } from "@testing-library/react";

import Loading from "../loading";

describe("app loading screen", () => {
  it("shows the animated mark and tells screen readers it is loading", () => {
    const { container } = render(<Loading />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe("/oyagist-animated/oyagist-loading.svg");
    expect(screen.getByRole("status").textContent).toContain("Loading");
  });
});
