import { act, fireEvent, render, screen } from "@testing-library/react";

import JoinCall from "@/app/chats/call/[token]/JoinCall";

type Handler = (data?: unknown) => void;
const handlers = new Map<string, Handler>();
const emitted: string[] = [];
/** What the server answers next; an Error is a timeout. */
let reply: object | Error;
const emit = (event: string, _data?: unknown, ack?: (error: Error | null, reply?: object) => void) => {
  emitted.push(event);
  if (reply instanceof Error) ack?.(reply);
  else ack?.(null, reply);
};
const socket = {
  connected: true,
  timeout: () => ({ emit }),
  emit,
  on: (event: string, handler: Handler) => handlers.set(event, handler),
  off: (event: string) => handlers.delete(event),
};
const joinFromLink = jest.fn();
const context = { state: { status: "idle" }, joinFromLink };

jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("@/app/providers/SocketProvider", () => ({ useSocket: () => socket }));
jest.mock("@/components/call/callContext", () => ({ useCall: () => context }));

const info = { callId: "c", callType: "video", host: { name: "Ada" }, count: 2 };
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  handlers.clear();
  emitted.length = 0;
  joinFromLink.mockClear();
  reply = { ...info, state: "open" };
});

it("asks, waits, and joins once let in", () => {
  render(<JoinCall token="t" />);
  expect(screen.getByText("Ada's call")).toBeTruthy();
  expect(screen.getByText(/2 in it now/)).toBeTruthy();
  reply = { ...info, state: "asking" };
  press("Ask to join");
  expect(screen.getByText("Waiting for Ada to let you in…")).toBeTruthy();
  expect(joinFromLink).not.toHaveBeenCalled();
  reply = { ...info, state: "let-in" };
  act(() => handlers.get("call:link-answer")?.({ callId: "c", state: "let-in" }));
  expect(joinFromLink).toHaveBeenCalledTimes(1);
  expect(joinFromLink.mock.calls[0][0]).toMatchObject({ callId: "c", callType: "video" });
});

it("says so when turned away, and offers no second try", () => {
  render(<JoinCall token="t" />);
  reply = { ...info, state: "asking" };
  press("Ask to join");
  act(() => handlers.get("call:link-answer")?.({ callId: "c", state: "refused" }));
  expect(screen.getByText("Ada didn't let you in.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Ask to join" })).toBeNull();
});

it("explains an ended call", () => {
  reply = { state: "ended" };
  render(<JoinCall token="t" />);
  expect(screen.getByText("This call has ended")).toBeTruthy();
});

it("can try again when nothing answers", () => {
  reply = new Error("timeout");
  render(<JoinCall token="t" />);
  reply = { ...info, state: "open" };
  press("Try again");
  expect(screen.getByRole("button", { name: "Ask to join" })).toBeTruthy();
});

it("asks again after a lost connection, and stops asking when the page is left", () => {
  const { unmount } = render(<JoinCall token="t" />);
  reply = { ...info, state: "asking" };
  press("Ask to join");
  act(() => handlers.get("connect")?.());
  expect(emitted).toEqual(["call:link-open", "call:link-ask", "call:link-ask"]);
  unmount();
  expect(emitted.at(-1)).toBe("call:link-cancel");
});
