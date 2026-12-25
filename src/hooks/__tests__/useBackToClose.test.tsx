import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";

import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { resetOverlayHistory } from "@/lib/overlayHistory";

function setTouch(touch: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: touch && query.includes("coarse"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}
const back = () =>
  act(async () => {
    window.history.back();
    await new Promise((resolve) => setTimeout(resolve, 60));
  });

function Controlled({ backToClose }: { backToClose?: boolean }) {
  const [open, setOpen] = useState(true);
  return (
    <Dialog open={open} onOpenChange={setOpen} backToClose={backToClose}>
      <DialogContent>
        <DialogTitle>Details</DialogTitle>
      </DialogContent>
    </Dialog>
  );
}

beforeEach(() => {
  resetOverlayHistory();
  setTouch(true);
  window.history.pushState({}, "", "/before");
  window.history.pushState({}, "", "/page");
});

it("closes a controlled dialog on Back", async () => {
  render(<Controlled />);
  await screen.findByText("Details");
  await back();
  await waitFor(() => expect(screen.queryByText("Details")).toBeNull());
  expect(window.location.pathname).toBe("/page");
});

it("closes a popover that keeps its own state, and works again when reopened", async () => {
  render(
    <Popover>
      <PopoverTrigger>Open</PopoverTrigger>
      <PopoverContent>Inside</PopoverContent>
    </Popover>
  );
  for (let i = 0; i < 2; i++) {
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    await screen.findByText("Inside");
    await back();
    await waitFor(() => expect(screen.queryByText("Inside")).toBeNull());
    expect(window.location.pathname).toBe("/page");
  }
});

it("closes only the inner dialog when two are open", async () => {
  render(
    <Dialog defaultOpen>
      <DialogContent>
        <DialogTitle>Outer</DialogTitle>
        <Dialog>
          <DialogTrigger>More</DialogTrigger>
          <DialogContent>
            <DialogTitle>Inner</DialogTitle>
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
  fireEvent.click(await screen.findByText("More"));
  await screen.findByText("Inner");
  await back();
  await waitFor(() => expect(screen.queryByText("Inner")).toBeNull());
  expect(screen.getByText("Outer")).toBeInTheDocument();
});

it.each([
  ["with a mouse", false, undefined],
  ["when the overlay has its own address", true, false],
])("adds no history entry %s", async (_name, touch, backToClose) => {
  setTouch(touch);
  const length = window.history.length;
  render(<Controlled backToClose={backToClose} />);
  await screen.findByText("Details");
  expect(window.history.length).toBe(length);
});
