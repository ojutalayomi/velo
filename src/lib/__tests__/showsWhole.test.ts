import { showsWhole } from "@/lib/call/callFeeds";

const size = (width: number, height: number) => ({ width, height });
const phone = size(390, 844);
const laptop = size(1280, 800);

it("shows a picture whole when filling would crop most of it", () => {
  expect(showsWhole(size(720, 1280), laptop)).toBe(true);
  expect(showsWhole(size(1280, 720), phone)).toBe(true);
});

it("fills the screen when the shapes are close", () => {
  expect(showsWhole(size(720, 1280), phone)).toBe(false);
  expect(showsWhole(size(480, 640), phone)).toBe(false);
  expect(showsWhole(size(1280, 720), laptop)).toBe(false);
});

it("waits for real sizes", () => {
  expect(showsWhole(size(0, 0), laptop)).toBe(false);
  expect(showsWhole(size(720, 1280), size(0, 0))).toBe(false);
});
