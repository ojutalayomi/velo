import { render, screen, waitFor } from "@testing-library/react";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { FullscreenSheet, FullscreenSheetContent, FullscreenSheetTitle } from "@/components/ui/fullscreen-sheet";

const blocked = () => document.documentElement.classList.contains("overscroll-y-none");

const layers = {
  Dialog: (open: boolean) => (
    <Dialog open={open}>
      <DialogContent>
        <DialogTitle>Hello</DialogTitle>
      </DialogContent>
    </Dialog>
  ),
  Drawer: (open: boolean) => (
    <Drawer open={open}>
      <DrawerContent>
        <DrawerTitle>Hello</DrawerTitle>
      </DrawerContent>
    </Drawer>
  ),
  FullscreenSheet: (open: boolean) => (
    <FullscreenSheet open={open}>
      <FullscreenSheetContent>
        <FullscreenSheetTitle>Hello</FullscreenSheetTitle>
      </FullscreenSheetContent>
    </FullscreenSheet>
  ),
};

describe.each(Object.entries(layers))("%s", (_name, layer) => {
  it("leaves pull-to-refresh alone while it is closed, even though it is rendered", () => {
    render(layer(false));
    expect(screen.queryByText("Hello")).toBeNull();
    expect(blocked()).toBe(false);
  });

  it("blocks pull-to-refresh while it is open, and gives it back once it has closed", async () => {
    const { rerender } = render(layer(true));
    expect(await screen.findByText("Hello")).toBeInTheDocument();
    expect(blocked()).toBe(true);

    rerender(layer(false));
    await waitFor(() => expect(blocked()).toBe(false));
  });
});
