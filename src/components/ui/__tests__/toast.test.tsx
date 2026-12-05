import { act, render, screen } from "@testing-library/react";

import { Toaster } from "@/components/ui/toast";
import { toast } from "@/lib/toast";

// The highest layer the app opens over a page: the call overlay is z-100, the banners in
// `app/clientComps.tsx` z-999. A toast tells the person what just happened in a sheet, dialog or
// drawer, so it has to sit above all of them (it was z-50, which put it behind the status composer).
const HIGHEST_APP_LAYER = 999;

describe("Toaster", () => {
  it("puts toasts above every sheet, dialog, drawer and overlay", async () => {
    render(<Toaster />);
    act(() => {
      toast.error("Boom");
    });
    await screen.findByText("Boom");

    const viewport = document.querySelector("[data-slot='toast-viewport']");
    expect(viewport).not.toBeNull();
    const layer = Number(/(?:^|\s)z-(\d+)(?:\s|$)/.exec(viewport!.className)?.[1]);
    expect(layer).toBeGreaterThan(HIGHEST_APP_LAYER);
  });
});
