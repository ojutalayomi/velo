/**
 * Where a floating widget (the mini player) may sit. Pure, so the rules can be tested without a
 * browser: a point is the widget's top-left corner in viewport pixels.
 */
export type Point = { x: number; y: number };
export type Size = { width: number; height: number };

/** Space kept between the widget and the screen edge. */
export const EDGE_MARGIN = 8;
/** How far a pointer must travel before a press becomes a drag (so a tap is never a nudge). */
export const DRAG_THRESHOLD = 4;
/** One arrow key press, and one with Shift held. */
export const NUDGE_STEP = 16;
export const NUDGE_STEP_LARGE = 64;

const within = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

/** Keeps the widget fully on screen. If it is larger than the screen, the top-left edge wins. */
export function clampPoint(point: Point, size: Size, viewport: Size, margin = EDGE_MARGIN): Point {
  return {
    x: within(point.x, margin, viewport.width - size.width - margin),
    y: within(point.y, margin, viewport.height - size.height - margin),
  };
}

/** The point a drag has reached: where the widget started, plus how far the pointer has moved. */
export function dragPoint(
  origin: Point,
  from: Point,
  to: Point,
  size: Size,
  viewport: Size
): Point {
  return clampPoint(
    { x: origin.x + (to.x - from.x), y: origin.y + (to.y - from.y) },
    size,
    viewport
  );
}

/** Whether the pointer has moved far enough from where it went down to count as a drag. */
export const passedThreshold = (from: Point, to: Point) =>
  Math.hypot(to.x - from.x, to.y - from.y) >= DRAG_THRESHOLD;

/** Moves the widget with the arrow keys; null for any other key. */
export function nudgePoint(
  point: Point,
  key: string,
  large: boolean,
  size: Size,
  viewport: Size
): Point | null {
  const step = large ? NUDGE_STEP_LARGE : NUDGE_STEP;
  const delta: Record<string, Point> = {
    ArrowLeft: { x: -step, y: 0 },
    ArrowRight: { x: step, y: 0 },
    ArrowUp: { x: 0, y: -step },
    ArrowDown: { x: 0, y: step },
  };
  const move = delta[key];
  return move ? clampPoint({ x: point.x + move.x, y: point.y + move.y }, size, viewport) : null;
}

/** A saved position, or null if it is missing or not two finite numbers. */
export function parsePoint(raw: string | null | undefined): Point | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<Point> | null;
    if (value && Number.isFinite(value.x) && Number.isFinite(value.y)) {
      return { x: value.x as number, y: value.y as number };
    }
  } catch {
    /* fall through */
  }
  return null;
}
