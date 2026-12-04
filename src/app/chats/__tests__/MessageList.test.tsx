import { render, screen } from "@testing-library/react";
import React from "react";

import { jumpToMessage } from "@/lib/chatJump";
import type { MessageAttributes } from "@/lib/types/type";

import MessageList from "../MessageList";

// jsdom has no layout, so the real virtualizer renders nothing. This stand-in renders every row
// and records what the list hands to it; the virtualizer itself is the library's job.
const mockScrollToIndex = jest.fn();
let mockProps: Record<string, any> = {};
jest.mock("@/hooks/useFreshAttachmentLinks", () => ({ useFreshAttachmentLinks: jest.fn() }));
jest.mock("react-virtuoso", () => {
  const React = jest.requireActual("react");
  return {
    GroupedVirtuoso: (props: any) => {
      mockProps = props;
      React.useImperativeHandle(props.ref, () => ({ scrollToIndex: mockScrollToIndex }));
      const { Header, Footer } = props.components;
      let n = 0;
      return (
        <div>
          <Header context={props.context} />
          {props.groupCounts.map((count: number, g: number) => (
            <section key={g}>
              {props.groupContent(g)}
              {Array.from({ length: count }, () => {
                const i = n++;
                // Like the real list: the item number offset by firstItemIndex, and no per-row data.
                return <div key={i}>{props.itemContent(props.firstItemIndex + i, g)}</div>;
              })}
            </section>
          ))}
          <Footer context={props.context} />
        </div>
      );
    },
  };
});
jest.mock("../MessageTab", () => ({
  __esModule: true,
  default: ({ message, isFirstInGroup }: { message: { _id: string; content: string }; isFirstInGroup: boolean }) => (
    <div id={message._id} data-first={String(isFirstInGroup)}>
      {message.content}
    </div>
  ),
}));

const msg = (n: number, sender = "you", day = 1): MessageAttributes =>
  ({
    _id: `m${n}`,
    chatId: "c1",
    content: `message ${n}`,
    timestamp: new Date(2026, 0, day, 10, n).toISOString(),
    sender: { id: sender },
    messageType: "Text",
  }) as unknown as MessageAttributes;

type Props = React.ComponentProps<typeof MessageList>;
const base: Props = {
  chatKey: "c1",
  messages: [],
  currentUserId: "me",
  setQuote: jest.fn(),
  header: <div>intro</div>,
  footer: <div>typing</div>,
  loadingMore: false,
  onLoadOlder: jest.fn(),
  onAtBottomChange: jest.fn(),
};
const ui = (over: Partial<Props>) => <MessageList {...base} {...over} />;

beforeEach(() => {
  mockScrollToIndex.mockClear();
  mockProps = {};
});

describe("MessageList", () => {
  it("groups messages by day and flags the first of each run from one sender", () => {
    render(ui({ messages: [msg(1, "you", 1), msg(2, "you", 1), msg(3, "me", 1), msg(4, "me", 2)] }));
    expect(mockProps.groupCounts).toEqual([3, 1]);
    expect(document.getElementById("m1")?.dataset.first).toBe("true");
    expect(document.getElementById("m2")?.dataset.first).toBe("false");
    expect(document.getElementById("m3")?.dataset.first).toBe("true");
    expect(document.getElementById("m4")?.dataset.first).toBe("true"); // a new day restarts the run
  });

  it("shows the intro, the typing footer and the loading spinner", () => {
    const { rerender } = render(ui({ messages: [msg(1)] }));
    expect(screen.getByText("intro")).toBeInTheDocument();
    expect(screen.getByText("typing")).toBeInTheDocument();
    expect(screen.queryByLabelText("Loading older")).not.toBeInTheDocument();
    rerender(ui({ messages: [msg(1)], loadingMore: true }));
    expect(screen.getByLabelText("Loading older")).toBeInTheDocument();
  });

  it("keeps the reading position when older messages arrive, and not when new ones do", () => {
    const { rerender } = render(ui({ messages: [msg(5), msg(6), msg(7)] }));
    const start = mockProps.firstItemIndex;
    rerender(ui({ messages: [msg(5), msg(6), msg(7), msg(8)] })); // newer at the bottom
    expect(mockProps.firstItemIndex).toBe(start);
    rerender(ui({ messages: [msg(3), msg(4), msg(5), msg(6), msg(7), msg(8)] })); // two older on top
    expect(mockProps.firstItemIndex).toBe(start - 2);
  });

  it("starts over when a different chat opens", () => {
    const { rerender } = render(ui({ messages: [msg(5), msg(6)] }));
    const start = mockProps.firstItemIndex;
    rerender(ui({ messages: [msg(3), msg(4), msg(5), msg(6)] }));
    expect(mockProps.firstItemIndex).toBe(start - 2);
    rerender(ui({ chatKey: "c2", messages: [msg(20), msg(21)] }));
    expect(mockProps.firstItemIndex).toBe(start);
  });

  it("jumps to a loaded message by index and refuses one that is not loaded", () => {
    render(ui({ messages: [msg(1), msg(2), msg(3)] }));
    expect(jumpToMessage("m3")).toBe(true);
    expect(mockScrollToIndex).toHaveBeenCalledWith(expect.objectContaining({ index: 2, align: "center" }));
    mockScrollToIndex.mockClear();
    expect(jumpToMessage("older-than-loaded")).toBe(false);
    expect(mockScrollToIndex).not.toHaveBeenCalled();
  });

  it("scrolls to the bottom for your own new message only", () => {
    const { rerender } = render(ui({ messages: [msg(1, "you")] }));
    mockScrollToIndex.mockClear();
    rerender(ui({ messages: [msg(1, "you"), msg(2, "you")] }));
    expect(mockScrollToIndex).not.toHaveBeenCalled();
    rerender(ui({ messages: [msg(1, "you"), msg(2, "you"), msg(3, "me")] }));
    expect(mockScrollToIndex).toHaveBeenCalledWith(expect.objectContaining({ index: "LAST" }));
  });

  it("does not scroll when your older messages are loaded above", () => {
    const { rerender } = render(ui({ messages: [msg(5, "me")] }));
    mockScrollToIndex.mockClear();
    rerender(ui({ messages: [msg(4, "me"), msg(5, "me")] }));
    expect(mockScrollToIndex).not.toHaveBeenCalled();
  });

  it("reports reaching the top and the bottom state to the page", () => {
    const onLoadOlder = jest.fn();
    const onAtBottomChange = jest.fn();
    render(ui({ messages: [msg(1)], onLoadOlder, onAtBottomChange }));
    mockProps.startReached(0);
    mockProps.atBottomStateChange(false);
    expect(onLoadOlder).toHaveBeenCalledTimes(1);
    expect(onAtBottomChange).toHaveBeenCalledWith(false);
  });

  it("follows new messages only while you are at the bottom", () => {
    render(ui({ messages: [msg(1)] }));
    expect(mockProps.followOutput(true)).toBe("smooth");
    expect(mockProps.followOutput(false)).toBe(false);
  });
});
