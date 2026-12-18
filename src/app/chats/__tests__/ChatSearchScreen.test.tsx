import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import React from "react";
import { Provider } from "react-redux";

import ChatSearchScreen from "@/app/chats/ChatSearchScreen";
import { resetChatLockStore, setChatLockEnabled, setChatLockUser } from "@/lib/chatLockStore";
import type { ConvoType, MessageAttributes } from "@/lib/types/type";
import chatReducer, { setMessages } from "@/redux/chatSlice";

const push = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
jest.mock("usehooks-ts", () => ({ useDebounceValue: (value: string) => [value] }));
jest.mock("@/app/chats/ChatListPage", () => ({
  __esModule: true,
  default: ({ filteredChats }: { filteredChats: () => ConvoType[] }) => (
    <ul data-testid="chat-rows">
      {filteredChats().map((chat) => (
        <li key={chat.id}>
          <a href={`/chats/${chat.id}`}>{chat.name}</a>
        </li>
      ))}
    </ul>
  ),
  chatHref: (chat: ConvoType) => (chat.type === "Group" ? `/chats/group/${chat.id}` : `/chats/${chat.id}`),
}));

const chat = (over: Partial<ConvoType>): ConvoType =>
  ({ id: "c", type: "DM", name: "Chat", displayPicture: "", lastUpdated: "2026-01-01T00:00:00Z", timestamp: "2026-01-01T00:00:00Z", ...over }) as ConvoType;

const conversations = [
  chat({ id: "c1", name: "Ada Lovelace" }),
  chat({ id: "g1", name: "Weekend Plans", type: "Group" }),
  chat({ id: "c2", name: "Secret Sam" }),
];

const hit = (over: Record<string, unknown>) => ({
  _id: "m1",
  chatId: "g1",
  content: "Let us meet at the lighthouse on Saturday",
  messageType: "Text",
  timestamp: "2026-01-01T10:00:00Z",
  sender: { id: "u2", name: "Bo Peep" },
  ...over,
});

let fetchMock: jest.Mock;
const respond = (results: unknown[], extra: Record<string, unknown> = {}) =>
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ results, hasMore: false, nextSkip: 20, ...extra }) });

const renderScreen = (onClose = jest.fn(), loaded: unknown[] = []) => {
  const store = configureStore({ reducer: { chat: chatReducer }, middleware: (m) => m({ serializableCheck: false, immutableCheck: false }) });
  store.dispatch(setMessages(loaded as MessageAttributes[]));
  render(
    <Provider store={store}>
      <ChatSearchScreen conversations={conversations} userId="me" onClose={onClose} />
    </Provider>
  );
  return onClose;
};
const type = (text: string) => fireEvent.change(screen.getByRole("searchbox"), { target: { value: text } });

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  fetchMock = jest.fn();
  global.fetch = fetchMock as never;
  setChatLockUser("me");
  resetChatLockStore();
  setChatLockUser("me");
});

describe("ChatSearchScreen", () => {
  it("starts with recent searches or a hint, and asks for two characters", () => {
    localStorage.setItem("velo:chat-recent-searches:me", JSON.stringify(["lighthouse"]));
    respond([]);
    renderScreen();
    expect(screen.getByText("lighthouse")).toBeTruthy();
    fireEvent.click(screen.getByText("lighthouse"));
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("lighthouse");
    fetchMock.mockClear();
    type("a");
    expect(screen.getByText(/at least 2 characters/i)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lists matching chats at once and matching messages from the server, with the match marked", async () => {
    respond([hit({})]);
    renderScreen();
    type("light");
    await screen.findByRole("button", { name: /Weekend Plans/ });
    expect(fetchMock).toHaveBeenCalledWith("/api/chats/search?q=light", expect.anything());
    const mark = document.querySelector("mark");
    expect(mark?.textContent?.toLowerCase()).toBe("light");
    expect(screen.getByText("Weekend Plans")).toBeTruthy();
    type("ada");
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
  });

  it("opens the chat at the message and remembers the search", async () => {
    respond([hit({})]);
    const onClose = renderScreen();
    type("lighthouse");
    fireEvent.click(await screen.findByRole("button", { name: /Weekend Plans/ }));
    expect(push).toHaveBeenCalledWith("/chats/group/g1?message=m1");
    expect(onClose).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem("velo:chat-recent-searches:me") ?? "[]")).toEqual(["lighthouse"]);
  });

  it("never shows messages from a locked chat", async () => {
    setChatLockEnabled("g1", true);
    respond([hit({}), hit({ _id: "m2", chatId: "c1", sender: { id: "u3", name: "Ada" }, content: "lighthouse keeper" })]);
    renderScreen();
    type("lighthouse");
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await screen.findByText("Ada Lovelace");
    expect(screen.queryByText("Weekend Plans")).toBeNull();
    expect(document.body.textContent).not.toContain("Saturday");
  });

  it("filters, and does not call the server for the chats-only filters", async () => {
    respond([]);
    renderScreen();
    fireEvent.click(screen.getByRole("button", { name: "Groups" }));
    type("weekend");
    expect(await screen.findByText("Weekend Plans")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says when nothing matches and when the search failed, with a retry", async () => {
    respond([]);
    renderScreen();
    type("zzzz");
    expect(await screen.findByText(/No results for/)).toBeTruthy();
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    type("yyyy");
    expect(await screen.findByRole("alert")).toBeTruthy();
    respond([hit({})]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("Weekend Plans");
  });

  it("closes with the back arrow and with Escape", () => {
    const onClose = renderScreen();
    fireEvent.click(screen.getByRole("button", { name: "Close search" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("answers from the messages already on the device before (and without) the server", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    renderScreen(jest.fn(), [hit({}) as unknown]);
    type("lighthouse");
    expect(screen.getByRole("button", { name: /Weekend Plans/ })).toBeTruthy();
    expect(await screen.findByText(/Couldn't search older messages/)).toBeTruthy();
  });

  it("shows a message found both locally and on the server once", async () => {
    respond([hit({}), hit({ _id: "m9", content: "an older lighthouse note", timestamp: "2025-01-01T00:00:00Z" })]);
    renderScreen(jest.fn(), [hit({})]);
    type("lighthouse");
    await waitFor(() => expect(document.querySelectorAll('section[aria-label="Messages"] li').length).toBe(2));
  });
});
