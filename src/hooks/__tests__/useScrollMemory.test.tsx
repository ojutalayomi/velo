import { fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";

import { clearScrollMemory, useScrollMemory } from "@/hooks/useScrollMemory";

function Page({ name, ready = true }: { name: string; ready?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useScrollMemory(ref, name, ready);
  return <div ref={ref} data-testid="box" />;
}
const box = () => screen.getByTestId("box");
const scrollTo = (top: number) => {
  box().scrollTop = top;
  fireEvent.scroll(box());
};

beforeEach(clearScrollMemory);

it("puts a page back where it was left", () => {
  const first = render(<Page name="home" />);
  scrollTo(420);
  first.unmount();
  render(<Page name="home" />);
  expect(box().scrollTop).toBe(420);
});

it("waits for the content, and does not save the short page's position meanwhile", () => {
  const first = render(<Page name="home" />);
  scrollTo(420);
  first.unmount();
  const { rerender } = render(<Page name="home" ready={false} />);
  scrollTo(0);
  rerender(<Page name="home" ready />);
  expect(box().scrollTop).toBe(420);
});

it("keeps one position per key, starting at the top", () => {
  const { rerender } = render(<Page name="home:forYou" />);
  scrollTo(300);
  rerender(<Page name="home:following" />);
  expect(box().scrollTop).toBe(0);
  rerender(<Page name="home:forYou" />);
  expect(box().scrollTop).toBe(300);
});
