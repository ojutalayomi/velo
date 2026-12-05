import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerFooter,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";

describe("Drawer", () => {
  it("opens from a trigger given through render and closes from a render-based close", async () => {
    render(
      <Drawer>
        <DrawerTrigger render={<button type="button" aria-label="Open options" />}>
          <span>icon</span>
        </DrawerTrigger>
        <DrawerContent>
          <DrawerTitle>Options</DrawerTitle>
          <DrawerFooter>
            <DrawerClose render={<Button variant="outline" />}>Cancel</DrawerClose>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    );

    const trigger = screen.getByRole("button", { name: "Open options" });
    // The trigger's own children survive being rendered into the custom element.
    expect(trigger).toHaveTextContent("icon");
    expect(screen.queryByText("Options")).toBeNull();

    fireEvent.click(trigger);
    expect(await screen.findByText("Options")).toBeInTheDocument();

    const cancel = screen.getByRole("button", { name: "Cancel" });
    // Rendered through our own Button, so it carries Button's styling.
    expect(cancel.className).toContain("border-input");
    fireEvent.click(cancel);
    await waitFor(() => expect(screen.queryByText("Options")).toBeNull());
  });

  it("keeps the render element's own children when the trigger has none", () => {
    render(
      <Drawer>
        <DrawerTrigger render={<button type="button">Attach</button>} />
        <DrawerContent>
          <DrawerTitle>Attach</DrawerTitle>
        </DrawerContent>
      </Drawer>
    );
    expect(screen.getByRole("button", { name: "Attach" })).toBeInTheDocument();
  });

  it("shows the drag handle at the top by default and can be told not to", async () => {
    const { rerender } = render(
      <Drawer open>
        <DrawerContent>
          <DrawerTitle>With handle</DrawerTitle>
        </DrawerContent>
      </Drawer>
    );
    await screen.findByText("With handle");
    const popup = document.querySelector('[data-slot="drawer-popup"]');
    // First thing inside the popup, above the content.
    expect(popup?.firstElementChild).toHaveAttribute("data-slot", "drawer-swipe-handle");

    rerender(
      <Drawer open showSwipeHandle={false}>
        <DrawerContent>
          <DrawerTitle>With handle</DrawerTitle>
        </DrawerContent>
      </Drawer>
    );
    expect(document.querySelector('[data-slot="drawer-swipe-handle"]')).toBeNull();
  });

  it("puts layerClassName on the backdrop and the viewport, not on the popup", async () => {
    render(
      <Drawer open>
        <DrawerContent layerClassName="z-[90]">
          <DrawerTitle>Raised</DrawerTitle>
        </DrawerContent>
      </Drawer>
    );
    await screen.findByText("Raised");

    const overlay = document.querySelector('[data-slot="drawer-overlay"]');
    const viewport = document.querySelector('[data-slot="drawer-viewport"]');
    const popup = document.querySelector('[data-slot="drawer-popup"]');
    expect(overlay).toHaveClass("z-[90]");
    expect(overlay).not.toHaveClass("z-50");
    expect(viewport).toHaveClass("z-[90]");
    expect(viewport).not.toHaveClass("z-50");
    expect(popup).not.toHaveClass("z-[90]");
  });
});
