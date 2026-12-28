import { act, render, screen, waitFor } from "@testing-library/react";
import type { Socket } from "socket.io-client";

import { CallProvider } from "@/components/call/CallProvider";
import { playChime } from "@/hooks/usePushSound";
import { setCallAlerts } from "@/lib/call/callAlerts";
import { startRingtone } from "@/lib/call/ringtone";

jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("@/lib/toast", () => ({ toast: Object.assign(jest.fn(), { error: jest.fn() }) }));
jest.mock("@/hooks/usePushSound", () => ({ playChime: jest.fn(() => Promise.resolve()) }));
jest.mock("@/lib/call/ringtone", () => ({ startRingtone: jest.fn(), stopRingtone: jest.fn() }));
jest.mock("@/lib/call/callPeer", () => ({
  acquireLocalMedia: async () => ({ getTracks: () => [], getAudioTracks: () => [], getVideoTracks: () => [] }),
  getIceServers: async () => [],
}));
jest.mock("@/components/call/CallOverlay", () => {
  const { useCall } = jest.requireActual("@/components/call/callContext");
  return function Fake() {
    const { state, startPeopleCall } = useCall();
    return (
      <button onClick={() => startPeopleCall({ callType: "audio", people: [], withLink: true })}>
        {state.status}:{state.asking.length}
      </button>
    );
  };
});

const handlers = new Map<string, (data?: unknown) => void>();
const emit = jest.fn();
const socket = {
  connected: true,
  on: (event: string, handler: (data?: unknown) => void) => handlers.set(event, handler),
  off: jest.fn(),
  emit,
} as unknown as Socket;
const server = (event: string, data?: unknown) => act(() => handlers.get(event)?.(data));
const setting = (calls: boolean) => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ preferences: { calls } }) })) as never;
};
const open = async () => {
  render(<CallProvider socket={socket}>{null}</CallProvider>);
  await act(async () => {});
};
const invite = { callId: "c", roomId: "", callerId: "a", callerName: "Ada", callType: "audio", chatType: "Group", people: true };

beforeEach(() => {
  jest.clearAllMocks();
  setCallAlerts(true);
});

it.each([true, false])("rings out loud only with call notifications on (%s)", async (calls) => {
  setting(calls);
  await open();
  await server("call:invite", invite);
  expect(screen.getByRole("button").textContent).toBe("incoming:0"); // shown either way
  expect(startRingtone).toHaveBeenCalledTimes(calls ? 1 : 0);
});

it.each([true, false])("chimes once for each person asking to join, only with call notifications on (%s)", async (calls) => {
  setting(calls);
  await open();
  await act(async () => screen.getByRole("button").click());
  await waitFor(() => expect(emit).toHaveBeenCalledWith("call:invite-people", expect.objectContaining({ link: true })));
  await server("call:initiated", { callId: "c" });
  const zee = { userId: "z", name: "Zee" };
  await server("call:asking", { callId: "c", people: [zee] });
  await server("call:asking", { callId: "c", people: [zee] }); // sent again, nobody new
  expect(playChime).toHaveBeenCalledTimes(calls ? 1 : 0);
  await server("call:asking", { callId: "c", people: [zee, { userId: "y", name: "Yemi" }] });
  expect(playChime).toHaveBeenCalledTimes(calls ? 2 : 0);
  expect(screen.getByRole("button").textContent).toBe("outgoing:2");
});
