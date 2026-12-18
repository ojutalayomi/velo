import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";

import InChatSearchResults from "@/components/chat/InChatSearchResults";

jest.mock("usehooks-ts", () => ({ useDebounceValue: (value: string) => [value] }));

const message = (over: Record<string, unknown>) => ({
  _id: "m1",
  chatId: "c1",
  content: "meet at the lighthouse",
  messageType: "Text",
  timestamp: "2026-01-01T10:00:00Z",
  sender: { id: "u2", name: "Bo Peep" },
  ...over,
});

let fetchMock: jest.Mock;
const respond = (results: unknown[]) =>
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ results, hasMore: false, nextSkip: 20 }) });

const renderResults = (query: string, messages: unknown[], onPick = jest.fn()) => {
  render(<InChatSearchResults chatId="c1" query={query} messages={messages as never} userId="me" onPick={onPick} />);
  return onPick;
};

beforeEach(() => {
  fetchMock = jest.fn();
  global.fetch = fetchMock as never;
});

describe("InChatSearchResults", () => {
  it("shows loaded matches at once and scopes the server search to the chat", async () => {
    respond([]);
    renderResults("lighthouse", [message({})]);
    expect(screen.getByRole("button", { name: /lighthouse/ })).toBeTruthy();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][0]).toContain("chatId=c1");
  });

  it("adds older messages from the server and passes the picked one on", async () => {
    respond([message({ _id: "old", content: "an old lighthouse", timestamp: "2024-01-01T00:00:00Z" })]);
    const onPick = renderResults("lighthouse", [message({})]);
    await waitFor(() => expect(screen.getAllByRole("button").length).toBe(2));
    fireEvent.click(screen.getAllByRole("button")[1]);
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ _id: "old" }));
  });

  it("says when nothing matches and when the server search failed", async () => {
    respond([]);
    renderResults("zzzz", []);
    expect(await screen.findByText("No messages found")).toBeTruthy();
  });

  it("keeps local matches when the server is unreachable", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    renderResults("lighthouse", [message({})]);
    expect(await screen.findByText(/Couldn't search older messages/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /lighthouse/ })).toBeTruthy();
  });
});
