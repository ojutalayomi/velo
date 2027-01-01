import { configureStore } from "@reduxjs/toolkit";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";

import ChatListPage from "@/app/chats/ChatListPage";
import chatReducer from "@/redux/chatSlice";
import statusReducer from "@/redux/statusSlice";
import userReducer from "@/redux/userSlice";
import utilsReducer from "@/redux/utilsSlice";

jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn() }), usePathname: () => "/chats" }));
jest.mock("next/link", () => ({ __esModule: true, default: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }));
jest.mock("@/app/providers/SocketProvider", () => ({ useSocket: () => ({ emit: jest.fn() }) }));
jest.mock("@/app/providers/UserProvider", () => ({ useUser: () => ({ userdata: { _id: "me" } }) }));
jest.mock("@/components/call/callContext", () => ({
  useOptionalCall: () => ({ state: { status: "idle" }, startCall: jest.fn() }),
}));
jest.mock("@/components/DeleteChatDialog", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/ReportDialog", () => ({ __esModule: true, default: () => null }));
jest.mock("@/lib/toast", () => ({ toast: Object.assign(jest.fn(), { error: jest.fn(), success: jest.fn() }) }));
jest.mock("@/lib/userRelations", () => ({ setUserBlocked: jest.fn(), setUserMuted: jest.fn() }));
jest.mock("usehooks-ts", () => ({ useMediaQuery: () => false }));

const chat = (over: Record<string, unknown>) =>
  ({
    id: "g1",
    type: "Group",
    name: "Study group",
    adminIds: ["boss"],
    lastMessage: "hi",
    timestamp: "",
    unread: 0,
    displayPicture: "",
    description: "",
    verified: false,
    favorite: false,
    pinned: false,
    deleted: false,
    archived: false,
    lastUpdated: new Date().toISOString(),
    participants: ["me", "boss", "bo"],
    online: false,
    isTypingList: [],
    ...over,
  }) as never;

async function openCard(c: never) {
  const store = configureStore({ reducer: { chat: chatReducer, utils: utilsReducer, user: userReducer, status: statusReducer } as never });
  render(
    <Provider store={store}>
      <ChatListPage filteredChats={() => [c]} />
    </Provider>
  );
  // The picture never loads in jsdom, so the avatar shows the name's first letters.
  await userEvent.click(screen.getByText("St"));
}

const buttons = () => screen.getAllByRole("button").map((b) => b.textContent);

beforeEach(() => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ blockedUserIds: [] }) });
});
afterEach(() => {
  // @ts-expect-error cleanup of the stubbed global
  delete global.fetch;
});

describe("chat list profile card: call buttons", () => {
  it("offers voice and video in an ordinary group", async () => {
    await openCard(chat({}));
    expect(buttons()).toEqual(expect.arrayContaining(["Voice", "Video"]));
  });

  it("hides them for a member of a group where only admins may post", async () => {
    await openCard(chat({ onlyAdminsCanSend: true }));
    expect(buttons()).toEqual(expect.arrayContaining(["Message", "Info"]));
    expect(buttons()).not.toContain("Voice");
    expect(buttons()).not.toContain("Video");
  });

  it("keeps them for an admin of that group, like the group's own header", async () => {
    await openCard(chat({ onlyAdminsCanSend: true, adminIds: ["me"] }));
    expect(buttons()).toEqual(expect.arrayContaining(["Voice", "Video"]));
  });
});
