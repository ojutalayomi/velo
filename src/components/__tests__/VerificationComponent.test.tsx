import { act, render } from "@testing-library/react";

import { Statuser } from "../VerificationComponent";

const ADA = "a".repeat(24);
const OBI = "b".repeat(24);
const marks = (el: HTMLElement) => [...el.querySelectorAll("svg")].map((svg) => svg.dataset.badge);

it("asks for everyone on the screen at once, once, and remembers the answer", async () => {
  jest.useFakeTimers();
  const fetchMock = jest.fn(async (..._args: unknown[]) => ({ ok: true, json: async () => ({ data: { [ADA]: "star:gold", [OBI]: "nonsense" } }) }));
  global.fetch = fetchMock as never;
  const people = (
    <>
      <Statuser userId={ADA} />
      <Statuser userId={ADA} />
      <Statuser userId={OBI} />
      <Statuser userId="not-an-id" />
      <Statuser />
    </>
  );
  const { container, unmount } = render(people);
  expect(marks(container)).toEqual(Array(5).fill("tick:brand")); // until it is known
  await act(async () => jest.advanceTimersByTimeAsync(100));
  expect(marks(container)).toEqual(["star:gold", "star:gold", "tick:brand", "tick:brand", "tick:brand"]);
  expect(fetchMock.mock.calls).toEqual([[`/api/badges?ids=${ADA},${OBI}`]]);
  expect(JSON.parse(localStorage.getItem("velo:badges")!)[ADA]).toBe("star:gold");

  unmount();
  const again = render(people);
  expect(marks(again.container)[0]).toBe("star:gold");
  await act(async () => jest.advanceTimersByTimeAsync(100));
  expect(fetchMock).toHaveBeenCalledTimes(1);
  jest.useRealTimers();
});
