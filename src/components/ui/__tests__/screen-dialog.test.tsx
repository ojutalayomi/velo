import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { ScreenDialog } from "@/components/ui/screen-dialog";

function setPhone(isPhone: boolean) {
  window.matchMedia = ((query: string) =>
    ({
      matches: isPhone,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    }) as unknown as MediaQueryList) as typeof window.matchMedia;
}

const Example = ({ onOpenChange = () => {}, open = true }: { onOpenChange?: (open: boolean) => void; open?: boolean }) => (
  <ScreenDialog open={open} onOpenChange={onOpenChange} title="New thing">
    <button>Inside</button>
  </ScreenDialog>
);

describe("ScreenDialog", () => {
  it("is a centred dialog on large screens, named for screen readers", () => {
    setPhone(false);
    render(<Example />);
    expect(screen.getByRole("dialog", { name: "New thing" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Inside" })).toBeInTheDocument();
    // It brings no close button of its own: the children draw the screen.
    expect(screen.queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
  });

  it("covers the whole screen on a phone", () => {
    setPhone(true);
    render(<Example />);
    const sheet = screen.getByRole("dialog", { name: "New thing" });
    expect(sheet.className).toContain("fixed");
    expect(sheet.className).toContain("w-screen");
    expect(screen.getByRole("button", { name: "Inside" })).toBeInTheDocument();
  });

  it("can be a dark canvas in either theme", () => {
    setPhone(false);
    const { unmount } = render(
      <ScreenDialog open onOpenChange={() => {}} title="Dark thing" dark>
        <button>Inside</button>
      </ScreenDialog>
    );
    expect(screen.getByRole("dialog", { name: "Dark thing" })).toHaveClass("dark", "bg-zinc-950");
    unmount();

    setPhone(true);
    render(
      <ScreenDialog open onOpenChange={() => {}} title="Dark thing" dark>
        <button>Inside</button>
      </ScreenDialog>
    );
    const sheet = screen.getByRole("dialog", { name: "Dark thing" });
    expect(sheet).toHaveClass("dark");
    expect(sheet).not.toHaveClass("bg-background");
  });

  it("reports Escape as a request to close", async () => {
    setPhone(false);
    const onOpenChange = jest.fn();
    render(<Example onOpenChange={onOpenChange} />);
    await userEvent.keyboard("{Escape}");
    expect(onOpenChange).toHaveBeenCalledWith(false, expect.anything());
  });

  it("renders nothing while closed", () => {
    setPhone(false);
    render(<Example open={false} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
