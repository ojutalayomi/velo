import { render } from "@testing-library/react";
import React from "react";

import { useThemeColor } from "@/hooks/useThemeColor";

function Probe({ color, priority }: { color: string; priority?: number }) {
  useThemeColor(color, priority);
  return null;
}

const meta = () => document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]:not([media])');

describe("useThemeColor", () => {
  beforeEach(() => {
    document.head.innerHTML = "";
  });

  it("sets the existing tag and restores it on unmount", () => {
    document.head.innerHTML = '<meta name="theme-color" content="#ffffff">';
    const { unmount } = render(<Probe color="#000000" />);
    expect(meta()?.getAttribute("content")).toBe("#000000");
    unmount();
    expect(meta()?.getAttribute("content")).toBe("#ffffff");
  });

  it("creates the tag when missing and removes it again", () => {
    const { unmount } = render(<Probe color="#123456" />);
    expect(meta()?.getAttribute("content")).toBe("#123456");
    unmount();
    expect(meta()).toBeNull();
  });

  it("leaves a tag with a media query alone", () => {
    document.head.innerHTML = '<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#111111">';
    render(<Probe color="#000000" />);
    expect(document.head.querySelector('meta[media]')?.getAttribute("content")).toBe("#111111");
    expect(document.head.querySelectorAll('meta[name="theme-color"]')).toHaveLength(2);
  });

  it("follows a changing colour, with a higher priority screen on top and the theme underneath", () => {
    document.head.innerHTML = '<meta name="theme-color" content="#ffffff">';
    const theme = render(<Probe color="#ffffff" />);
    const screen = render(<Probe color="#000000" priority={1} />);
    expect(meta()?.getAttribute("content")).toBe("#000000");
    theme.rerender(<Probe color="#09090b" />); // the theme changes while the screen is open
    expect(meta()?.getAttribute("content")).toBe("#000000");
    screen.unmount();
    expect(meta()?.getAttribute("content")).toBe("#09090b");
    theme.unmount();
    expect(meta()?.getAttribute("content")).toBe("#ffffff");
  });
});
