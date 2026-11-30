import { createJitteredRunner } from "@/lib/jitteredRunner";

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it("waits a random moment, up to the spread, then runs once", () => {
  const run = jest.fn();
  const runner = createJitteredRunner(run, 3000, () => 0.5);
  runner.trigger();
  jest.advanceTimersByTime(1499);
  expect(run).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);
  expect(run).toHaveBeenCalledTimes(1);
});

it("never waits longer than the spread", () => {
  const run = jest.fn();
  createJitteredRunner(run, 3000, () => 0.999999).trigger();
  jest.advanceTimersByTime(3000);
  expect(run).toHaveBeenCalledTimes(1);
});

it("folds triggers that arrive while waiting into one run", () => {
  const run = jest.fn();
  const runner = createJitteredRunner(run, 1000, () => 0.5);
  runner.trigger();
  runner.trigger();
  runner.trigger();
  jest.advanceTimersByTime(5000);
  expect(run).toHaveBeenCalledTimes(1);
  runner.trigger();
  jest.advanceTimersByTime(5000);
  expect(run).toHaveBeenCalledTimes(2);
});

it("cancel stops a pending run", () => {
  const run = jest.fn();
  const runner = createJitteredRunner(run, 1000, () => 0.5);
  runner.trigger();
  runner.cancel();
  jest.advanceTimersByTime(5000);
  expect(run).not.toHaveBeenCalled();
});

it("spreads many clients over the window", () => {
  const delays: number[] = [];
  for (let i = 0; i < 1000; i++) {
    const spy = jest.fn(() => delays.push(Date.now()));
    createJitteredRunner(spy, 3000).trigger();
  }
  const start = Date.now();
  jest.advanceTimersByTime(3000);
  const buckets = new Set(delays.map((t) => Math.floor((t - start) / 500)));
  expect(delays).toHaveLength(1000);
  expect(buckets.size).toBeGreaterThanOrEqual(5);
});
