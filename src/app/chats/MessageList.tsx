"use client";

import { Loader2 } from "lucide-react";
import {
  ComponentProps,
  CSSProperties,
  ReactNode,
  Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { GroupedVirtuoso, GroupedVirtuosoHandle } from "react-virtuoso";

import { useFreshAttachmentLinks } from "@/hooks/useFreshAttachmentLinks";
import { registerMessageJumper } from "@/lib/chatJump";
import type { MessageAttributes } from "@/lib/types/type";

import { DayLabel, getDayKey } from "./DateDivider";
import MessageTab from "./MessageTab";

/**
 * Must stay positive and far from zero: the list's first index goes down by the number of
 * messages added above, and Virtuoso rejects values below zero.
 */
const START_INDEX = 1_000_000;

export interface MessageListHandle {
  scrollToBottom: () => void;
}

interface Row {
  message: MessageAttributes;
  /** First of a run from the same sender: shows the tail and the name. */
  first: boolean;
}

interface Day {
  key: string;
  timestamp: string;
}

/** Messages (oldest first) become rows grouped by day, so each day can have a sticky label. */
function buildRows(messages: MessageAttributes[]) {
  const rows: Row[] = [];
  const days: Day[] = [];
  const groupCounts: number[] = [];
  let previous: MessageAttributes | undefined;
  for (const message of messages) {
    const key = getDayKey(message.timestamp);
    if (days[days.length - 1]?.key !== key) {
      days.push({ key, timestamp: message.timestamp });
      groupCounts.push(0);
      previous = undefined;
    }
    groupCounts[groupCounts.length - 1]++;
    rows.push({
      message,
      first:
        !previous ||
        previous.sender?.id !== message.sender?.id ||
        previous.messageType === "Announcement" ||
        message.messageType === "Announcement",
    });
    previous = message;
  }
  return { rows, days, groupCounts };
}

interface ListContext {
  header: ReactNode;
  footer: ReactNode;
  loadingMore: boolean;
}

// Defined once, outside the component: a new component type on every render would remount them.
const Header = ({ context }: { context?: ListContext }) => (
  <div className="px-2 pt-4 pb-4">
    {context?.header}
    {context?.loadingMore && (
      <div className="flex justify-center pt-4">
        <Loader2 className="size-6 animate-spin text-gray-400" aria-label="Loading older" />
      </div>
    )}
  </div>
);

const Footer = ({ context }: { context?: ListContext }) => (
  <div className="px-2 pb-12">{context?.footer}</div>
);

/** The pinned day label floats over the messages; it must not swallow taps on them. */
const TopItemList = ({ style, children }: { style?: CSSProperties; children?: ReactNode }) => (
  <div style={{ ...style, pointerEvents: "none" }}>{children}</div>
);

const noSubscription = () => () => {};

const COMPONENTS = { Header, Footer, TopItemList };

/**
 * The chat's message list. Only the rows near the screen are mounted, so a long history costs the
 * same as a short one, and scrolling stays smooth on phones. Used by both direct and group chats.
 */
export default function MessageList({
  ref,
  chatKey,
  messages,
  currentUserId,
  setQuote,
  header,
  footer,
  loadingMore,
  onLoadOlder,
  onAtBottomChange,
  style,
}: {
  ref?: Ref<MessageListHandle>;
  /** Changes when a different chat opens; the list starts afresh at the newest message. */
  chatKey: string;
  /** This chat's loaded messages, oldest first. */
  messages: MessageAttributes[];
  currentUserId: string;
  setQuote: ComponentProps<typeof MessageTab>["setQuote"];
  /** Shown above the oldest message (the person or group intro). */
  header: ReactNode;
  /** Shown under the newest message (typing indicator). */
  footer: ReactNode;
  loadingMore: boolean;
  /** The top was reached: fetch older messages if there are any. */
  onLoadOlder: () => void;
  onAtBottomChange: (atBottom: boolean) => void;
  style?: CSSProperties;
}) {
  const virtuoso = useRef<GroupedVirtuosoHandle>(null);
  // Virtuoso scrolls to the newest message while it renders, with requestAnimationFrame, which does
  // not exist on the server: it threw there and took the whole page's server render with it.
  const inBrowser = useSyncExternalStore(noSubscription, () => true, () => false);
  // Saved file links expire; replace the stale ones of this chat's messages.
  useFreshAttachmentLinks(messages);
  const { rows, days, groupCounts } = useMemo(() => buildRows(messages), [messages]);

  // Older messages arriving at the top must not move what the reader is looking at, so the list is
  // told how many items were added above. (State adjusted during render, guarded to run once.)
  const firstId = rows.length ? String(rows[0].message._id) : "";
  const [anchor, setAnchor] = useState({ chatKey, firstId, index: START_INDEX });
  let firstItemIndex = anchor.index;
  if (anchor.chatKey !== chatKey) {
    firstItemIndex = START_INDEX;
    setAnchor({ chatKey, firstId, index: START_INDEX });
  } else if (anchor.firstId !== firstId) {
    const added = anchor.firstId
      ? rows.findIndex((r) => String(r.message._id) === anchor.firstId)
      : -1;
    firstItemIndex = added > 0 ? anchor.index - added : anchor.index;
    setAnchor({ chatKey, firstId, index: firstItemIndex });
  }

  // The list's callbacks must keep a stable identity, so they read the latest values from here.
  const latest = useRef({ rows, onLoadOlder, onAtBottomChange, firstItemIndex });
  useEffect(() => {
    latest.current = { rows, onLoadOlder, onAtBottomChange, firstItemIndex };
  });
  const visibleEnd = useRef(0);

  const scrollToBottom = useCallback(() => {
    virtuoso.current?.scrollToIndex({ index: "LAST", align: "end", behavior: "smooth" });
  }, []);
  useImperativeHandle(ref, () => ({ scrollToBottom }), [scrollToBottom]);

  useEffect(
    () =>
      registerMessageJumper((id) => {
        const index = latest.current.rows.findIndex((r) => String(r.message._id) === id);
        if (index < 0) return false;
        // Smooth when it is close; a long animated scroll over unmeasured rows lands badly.
        const near = Math.abs(index - (visibleEnd.current - latest.current.firstItemIndex)) < 15;
        virtuoso.current?.scrollToIndex({
          index,
          align: "center",
          behavior: near ? "smooth" : "auto",
        });
        return true;
      }),
    []
  );

  // Your own message always brings you to the bottom, even if you were reading older ones.
  const last = rows[rows.length - 1]?.message;
  const lastId = last ? String(last._id) : "";
  const lastMine = !!last && last.sender?.id === currentUserId;
  const seen = useRef({ chatKey, lastId });
  useEffect(() => {
    const before = seen.current;
    seen.current = { chatKey, lastId };
    if (before.chatKey === chatKey && before.lastId !== lastId && lastMine) scrollToBottom();
  }, [chatKey, lastId, lastMine, scrollToBottom]);

  // Rows are looked up by index, not through the `data` prop: in a grouped list Virtuoso indexes
  // `data` as if the day headers were items too, which hands every row the wrong message.
  // The index it passes is the item's number (headers not counted), offset by `firstItemIndex`.
  const itemContent = useCallback(
    (index: number) => {
      const row = rows[index - firstItemIndex];
      if (!row) return null;
      return (
        // A flex column keeps each message's own top margin inside the measured row.
        <div className="flex flex-col px-2">
          <MessageTab message={row.message} setQuote={setQuote} isFirstInGroup={row.first} />
        </div>
      );
    },
    [rows, firstItemIndex, setQuote]
  );
  const itemKey = useCallback(
    (index: number) => String(rows[index - firstItemIndex]?.message._id ?? index),
    [rows, firstItemIndex]
  );
  const groupContent = useCallback(
    (index: number) => <DayLabel timestamp={days[index]?.timestamp ?? ""} />,
    [days]
  );
  const context = useMemo<ListContext>(
    () => ({ header, footer, loadingMore }),
    [header, footer, loadingMore]
  );

  // This component owns its whole box: a flex child that takes the space left in the page, with
  // the list absolutely filling it. Both layers matter. `height: 100%` alone collapses to the
  // content's height inside a flex child, and the list then grows as rows mount instead of
  // scrolling (`npm run check:message-list` tests this in a real browser).
  return (
    <div data-testid="message-list" className="relative min-h-0 flex-1">
      <div className="absolute inset-0">
        {inBrowser ? (
          <GroupedVirtuoso
            key={chatKey}
            ref={virtuoso}
            className="overflow-x-hidden overscroll-contain"
            style={{ height: "100%", ...style }}
            groupCounts={groupCounts}
            firstItemIndex={firstItemIndex}
            initialTopMostItemIndex={{ index: "LAST", align: "end" }}
            itemContent={itemContent}
            groupContent={groupContent}
            computeItemKey={itemKey}
            components={COMPONENTS}
            context={context}
            defaultItemHeight={64}
            increaseViewportBy={{ top: 600, bottom: 400 }}
            atBottomThreshold={100}
            atBottomStateChange={(atBottom) => latest.current.onAtBottomChange(atBottom)}
            followOutput={(atBottom) => (atBottom ? "smooth" : false)}
            startReached={() => latest.current.onLoadOlder()}
            rangeChanged={(range) => {
              visibleEnd.current = range.endIndex;
            }}
          />
        ) : (
          <Header context={context} />
        )}
      </div>
    </div>
  );
}
