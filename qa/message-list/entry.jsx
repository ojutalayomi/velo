import { configureStore } from "@reduxjs/toolkit";
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";

import MessageList from "@/app/chats/MessageList";

const DAY = 86_400_000;
const count = Number(new URLSearchParams(location.hash.slice(1)).get("count") ?? 400);
const messages = Array.from({ length: count }, (_, i) => ({
  _id: `m${i}`,
  chatId: "c1",
  content: `message ${i}`,
  sender: { id: i % 3 ? "you" : "me" },
  messageType: "Text",
  timestamp: new Date(Date.UTC(2026, 0, 1) + Math.floor(i / 20) * DAY + i * 60_000).toISOString(),
}));

// The same box the chat pages give the list: a full-height flex column that is capped at the
// screen height but has no explicit height of its own, with other bars above and below it.
function App() {
  return (
    <div style={{ height: "100vh", display: "flex" }}>
      <div className="flex size-full max-h-screen min-h-screen flex-1 flex-col overflow-hidden">
        <div style={{ height: 56, flexShrink: 0 }}>header</div>
        <div style={{ height: 40, flexShrink: 0 }}>pinned bar</div>
        <MessageList
          chatKey="c1"
          messages={messages}
          currentUserId="me"
          setQuote={() => {}}
          header={<div style={{ textAlign: "center" }}>intro</div>}
          footer={<div>typing</div>}
          loadingMore={false}
          onLoadOlder={() => {}}
          onAtBottomChange={() => {}}
        />
        <div style={{ height: 64, flexShrink: 0 }}>composer</div>
      </div>
    </div>
  );
}

// The list dispatches refreshed attachment links; these messages have none, so an empty store will do.
const store = configureStore({ reducer: (state = {}) => state });

createRoot(document.getElementById("root")).render(
  <Provider store={store}>
    <App />
  </Provider>
);
