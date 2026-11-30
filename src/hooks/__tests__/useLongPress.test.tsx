import { act, fireEvent, render } from "@testing-library/react";
import React from "react";

import { useLongPress } from "../useLongPress";

function Target({ onLongPress }: { onLongPress: () => void }) {
  const handlers = useLongPress(onLongPress, 1000);
  return <div data-testid="t" {...handlers} />;
}

const touch = (x: number, y: number) => ({ touches: [{ clientX: x, clientY: y }] });

describe("useLongPress", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("fires after the finger is held", () => {
    const fn = jest.fn();
    const { getByTestId } = render(<Target onLongPress={fn} />);
    fireEvent.touchStart(getByTestId("t"), touch(10, 10));
    act(() => void jest.advanceTimersByTime(999));
    expect(fn).not.toHaveBeenCalled();
    act(() => void jest.advanceTimersByTime(2));
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("does not fire when lifted early, cancelled or moved", () => {
    const fn = jest.fn();
    const { getByTestId } = render(<Target onLongPress={fn} />);
    const el = getByTestId("t");
    fireEvent.touchStart(el, touch(10, 10));
    fireEvent.touchEnd(el);
    fireEvent.touchStart(el, touch(10, 10));
    fireEvent.touchMove(el, touch(10, 40)); // scrolling
    fireEvent.touchStart(el, touch(10, 10));
    fireEvent.touchCancel(el);
    act(() => void jest.advanceTimersByTime(2000));
    expect(fn).not.toHaveBeenCalled();
  });

  it("ignores finger jitter", () => {
    const fn = jest.fn();
    const { getByTestId } = render(<Target onLongPress={fn} />);
    const el = getByTestId("t");
    fireEvent.touchStart(el, touch(10, 10));
    fireEvent.touchMove(el, touch(13, 12));
    act(() => void jest.advanceTimersByTime(1001));
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("adds no listeners to the document and clears its timer on unmount", () => {
    const add = jest.spyOn(document, "addEventListener");
    const fn = jest.fn();
    const { getByTestId, unmount } = render(<Target onLongPress={fn} />);
    for (let i = 0; i < 5; i++) fireEvent.touchStart(getByTestId("t"), touch(1, 1));
    expect(add.mock.calls.filter(([type]) => String(type).startsWith("touch"))).toHaveLength(0);
    unmount();
    act(() => void jest.advanceTimersByTime(2000));
    expect(fn).not.toHaveBeenCalled();
    add.mockRestore();
  });
});
