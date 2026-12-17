import { configureStore } from "@reduxjs/toolkit";
import { render, waitFor } from "@testing-library/react";
import React from "react";
import { Provider } from "react-redux";

import { useOpenAtMessage } from "@/hooks/useOpenAtMessage";
import chatReducer, { setMessages } from "@/redux/chatSlice";

const replace = jest.fn();
let search = "message=m9";
jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/chats/c1",
  useSearchParams: () => new URLSearchParams(search),
}));
const jump = jest.fn();
jest.mock("@/lib/chatJump", () => ({ jumpToMessage: (id: string) => jump(id) }));

function Probe({ chatId }: { chatId?: string }) {
  useOpenAtMessage(chatId);
  return null;
}

const setup = (messages: { _id: string }[] = []) => {
  const store = configureStore({ reducer: { chat: chatReducer } });
  store.dispatch(setMessages(messages as never));
  render(
    <Provider store={store}>
      <Probe chatId="c1" />
    </Provider>
  );
  return store;
};

beforeEach(() => {
  replace.mockClear();
  jump.mockReset();
  search = "message=m9";
  global.fetch = jest.fn() as never;
});

describe("useOpenAtMessage", () => {
  it("jumps to a message that is already loaded, then removes the parameter", async () => {
    jump.mockReturnValue(true);
    setup([{ _id: "m9" }]);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/chats/c1", { scroll: false }));
    expect(jump).toHaveBeenCalledWith("m9");
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("fetches the messages around one that isn't loaded, merges them, then jumps", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ messages: [{ _id: "m8", timestamp: "2026-01-01T00:00:00Z" }, { _id: "m9", timestamp: "2026-01-01T00:00:01Z" }] }),
    });
    jump.mockImplementation(() => true);
    const store = setup([]);
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(global.fetch).toHaveBeenCalledWith("/api/chats/messages?chatId=c1&around=m9");
    expect(store.getState().chat.messages.map((m) => String(m._id))).toContain("m9");
  });

  it("gives up cleanly when the message is gone", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 404, json: async () => ({}) });
    setup([]);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/chats/c1", { scroll: false }));
    expect(jump).not.toHaveBeenCalled();
  });

  it("does nothing without the parameter", () => {
    search = "";
    setup([{ _id: "m9" }]);
    expect(jump).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });
});
