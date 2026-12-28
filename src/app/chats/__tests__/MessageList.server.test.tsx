/**
 * @jest-environment node
 */
import { renderToString } from "react-dom/server";

import MessageList from "../MessageList";

jest.mock("../MessageTab", () => ({ __esModule: true, default: () => null }));
jest.mock("@/hooks/useFreshAttachmentLinks", () => ({ useFreshAttachmentLinks: () => {} }));

// Node has no requestAnimationFrame, like the server that renders the page.
it.each([0, 3])("renders on the server, with the chat's intro (%s messages)", (count) => {
  expect(typeof requestAnimationFrame).toBe("undefined");
  const messages = Array.from({ length: count }, (_, i) => ({
    _id: `m${i}`,
    timestamp: "2026-01-01T10:00:00.000Z",
    sender: { id: "a" },
    messageType: "Text",
  }));
  const html = renderToString(
    <MessageList
      chatKey="c"
      messages={messages as never}
      currentUserId="me"
      setQuote={() => {}}
      header={<p>Intro</p>}
      footer={null}
      loadingMore={false}
      onLoadOlder={() => {}}
      onAtBottomChange={() => {}}
    />
  );
  expect(html).toContain("Intro");
});
