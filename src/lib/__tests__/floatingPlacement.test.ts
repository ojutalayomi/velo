import {
  clampPoint,
  dragPoint,
  EDGE_MARGIN,
  NUDGE_STEP,
  NUDGE_STEP_LARGE,
  nudgePoint,
  parsePoint,
  passedThreshold,
} from "../floatingPlacement";

const viewport = { width: 400, height: 800 };
const size = { width: 300, height: 80 };

describe("clampPoint", () => {
  it("leaves a point that fits alone", () => {
    expect(clampPoint({ x: 50, y: 100 }, size, viewport)).toEqual({ x: 50, y: 100 });
  });

  it("keeps the widget on screen on every side, with a margin", () => {
    expect(clampPoint({ x: -50, y: -50 }, size, viewport)).toEqual({
      x: EDGE_MARGIN,
      y: EDGE_MARGIN,
    });
    expect(clampPoint({ x: 999, y: 999 }, size, viewport)).toEqual({
      x: 400 - 300 - EDGE_MARGIN,
      y: 800 - 80 - EDGE_MARGIN,
    });
  });

  it("pins a widget larger than the screen to the top-left edge", () => {
    expect(clampPoint({ x: 200, y: 200 }, { width: 500, height: 900 }, viewport)).toEqual({
      x: EDGE_MARGIN,
      y: EDGE_MARGIN,
    });
  });
});

describe("dragPoint", () => {
  it("moves by how far the pointer travelled", () => {
    expect(
      dragPoint({ x: 50, y: 100 }, { x: 10, y: 10 }, { x: 40, y: 60 }, size, viewport)
    ).toEqual({ x: 80, y: 150 });
  });

  it("can't be dragged off screen", () => {
    expect(
      dragPoint({ x: 50, y: 100 }, { x: 0, y: 0 }, { x: 900, y: -900 }, size, viewport)
    ).toEqual({
      x: 400 - 300 - EDGE_MARGIN,
      y: EDGE_MARGIN,
    });
  });
});

describe("passedThreshold", () => {
  it("treats a tiny wobble as a tap and a real move as a drag", () => {
    expect(passedThreshold({ x: 0, y: 0 }, { x: 2, y: 1 })).toBe(false);
    expect(passedThreshold({ x: 0, y: 0 }, { x: 3, y: 3 })).toBe(true);
  });
});

describe("nudgePoint", () => {
  const at = { x: 50, y: 100 };

  it("moves with the arrow keys, further with Shift", () => {
    expect(nudgePoint(at, "ArrowLeft", false, size, viewport)).toEqual({
      x: 50 - NUDGE_STEP,
      y: 100,
    });
    expect(nudgePoint(at, "ArrowDown", false, size, viewport)).toEqual({
      x: 50,
      y: 100 + NUDGE_STEP,
    });
    expect(nudgePoint(at, "ArrowUp", true, size, viewport)).toEqual({
      x: 50,
      y: 100 - NUDGE_STEP_LARGE,
    });
  });

  it("stops at the edge", () => {
    expect(nudgePoint({ x: EDGE_MARGIN, y: 100 }, "ArrowLeft", true, size, viewport)).toEqual({
      x: EDGE_MARGIN,
      y: 100,
    });
  });

  it("ignores other keys, so typing isn't swallowed", () => {
    expect(nudgePoint(at, "a", false, size, viewport)).toBeNull();
    expect(nudgePoint(at, "Enter", false, size, viewport)).toBeNull();
  });
});

describe("parsePoint", () => {
  it("reads a saved position", () => {
    expect(parsePoint('{"x":12,"y":34}')).toEqual({ x: 12, y: 34 });
  });

  it("refuses anything that isn't two numbers", () => {
    for (const bad of [
      null,
      undefined,
      "",
      "nope",
      "{}",
      '{"x":1}',
      '{"x":"1","y":2}',
      '{"x":null,"y":2}',
      "[1,2]",
    ]) {
      expect(parsePoint(bad as string)).toBeNull();
    }
  });
});
