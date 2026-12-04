import { configureStore } from "@reduxjs/toolkit";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { Provider } from "react-redux";

import { useFreshAttachmentLinks } from "@/hooks/useFreshAttachmentLinks";
import type { MessageAttributes } from "@/lib/types/type";
import chatReducer, { setMessages } from "@/redux/chatSlice";

const stale = (id: string) =>
  ({
    _id: id,
    chatId: "c1",
    timestamp: "2026-01-01T00:00:00.000Z",
    attachments: [{ key: "k", name: "n", type: "image/png", url: "https://files-for-chat.s3.amazonaws.com/k" }],
  }) as unknown as MessageAttributes;

function setup(messages: MessageAttributes[]) {
  const store = configureStore({ reducer: { chat: chatReducer } });
  store.dispatch(setMessages(messages));
  const wrapper = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>;
  return { store, wrapper };
}

const fetchMock = jest.fn();
beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as never;
});

it("asks once for stale links and stores the new ones", async () => {
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ links: { m1: [{ key: "k", url: "https://files-for-chat.s3.amazonaws.com/k?X-Amz-Signature=new" }] } }) });
  const { store, wrapper } = setup([stale("m1")]);
  renderHook(() => useFreshAttachmentLinks(store.getState().chat.messages), { wrapper });
  await waitFor(() => expect(store.getState().chat.messages[0].attachments?.[0].url).toContain("X-Amz-Signature=new"));
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ messageIds: ["m1"] });
});

it("does nothing when no link is stale", async () => {
  const fine = { ...stale("m2"), attachments: [{ key: "k", name: "n", type: "image/png", url: "https://post-s.s3.amazonaws.com/k" }] } as unknown as MessageAttributes;
  const { store, wrapper } = setup([fine]);
  renderHook(() => useFreshAttachmentLinks(store.getState().chat.messages), { wrapper });
  await new Promise((r) => setTimeout(r, 20));
  expect(fetchMock).not.toHaveBeenCalled();
});

it("does not hammer the server after a failed attempt", async () => {
  fetchMock.mockResolvedValue({ ok: false });
  const { store, wrapper } = setup([stale("m3")]);
  const { rerender } = renderHook(() => useFreshAttachmentLinks(store.getState().chat.messages), { wrapper });
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  rerender();
  rerender();
  await new Promise((r) => setTimeout(r, 20));
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
