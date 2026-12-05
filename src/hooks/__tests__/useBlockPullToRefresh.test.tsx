import { render } from "@testing-library/react";

import { useBlockPullToRefresh } from "@/hooks/useBlockPullToRefresh";

function Page() {
  useBlockPullToRefresh();
  return null;
}

const blocked = () =>
  document.documentElement.classList.contains("overscroll-y-none") && document.body.classList.contains("overscroll-y-none");
const free = () =>
  !document.documentElement.classList.contains("overscroll-y-none") && !document.body.classList.contains("overscroll-y-none");

describe("useBlockPullToRefresh", () => {
  it("blocks pull-to-refresh on the page while it is mounted, and gives it back after", () => {
    expect(free()).toBe(true);
    const { unmount } = render(<Page />);
    expect(blocked()).toBe(true);
    unmount();
    expect(free()).toBe(true);
  });

  it("keeps it blocked until the last of two overlapping pages has gone", () => {
    const first = render(<Page />);
    const second = render(<Page />);
    first.unmount();
    expect(blocked()).toBe(true);
    second.unmount();
    expect(free()).toBe(true);
  });
});
