import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";

import ChatTextarea from "@/app/chats/ChatTextarea";
import MessageList from "@/app/chats/MessageList";
import ThemeProvider from "@/app/providers/ThemeProvider";
import { FileStorageProvider } from "@/hooks/useFileStorage";
import { trackKeyboard } from "@/lib/keyboardViewport";
import { store } from "@/redux/store";

const messages = Array.from({ length: 60 }, (_, i) => ({
  _id: `m${i}`,
  chatId: "c1",
  content: `message ${i}`,
  sender: { id: i % 3 ? "you" : "me" },
  messageType: "Text",
  timestamp: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString(),
}));

// The same boxes as the chat layout (app/chats/clientComps.tsx) and the DM page's root.
function App() {
  const [text, setText] = useState("");
  return (
    <div className="flex items-center justify-between">
      <div className="flex flex-col h-screen w-full tablets1:w-2/4 relative">chat list</div>
      <div
        data-chat-screen
        className="chat-screen chat-screen-height tablets1:flex bg-gray-50 dark:bg-zinc-950 border-l z-10 flex size-full flex-1 flex-col overflow-hidden tablets1:z-[unset] tablets1:w-auto mobile:absolute"
      >
        <div id="header" className="sticky top-0 z-10 flex min-h-12 items-center border-b px-3 py-2">Header</div>
        <MessageList
          chatKey="c1"
          messages={messages}
          currentUserId="me"
          setQuote={() => {}}
          header={null}
          footer={null}
          loadingMore={false}
          onLoadOlder={() => {}}
          onAtBottomChange={() => {}}
        />
        <div id="scroll-button" className="chat-scroll-button absolute right-0 size-10" />
        <ChatTextarea
          quote={{ message: {}, state: false }}
          newMessage={text}
          setNewMessage={setText}
          handleSendMessage={() => {}}
          closeQuote={() => {}}
        />
      </div>
    </div>
  );
}

trackKeyboard();
createRoot(document.getElementById("root")).render(
  <Provider store={store}>
    <ThemeProvider>
      <FileStorageProvider>
        <App />
      </FileStorageProvider>
    </ThemeProvider>
  </Provider>
);
