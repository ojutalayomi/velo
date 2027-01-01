import { configureStore } from "@reduxjs/toolkit";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";

import MessageTab from "@/app/chats/MessageTab";
import { AssistantChatContext } from "@/components/chat/AiActions";
import { onComposerPrefill } from "@/lib/composePrefill";
import { toast } from "@/lib/toast";
import chatReducer from "@/redux/chatSlice";
import userReducer from "@/redux/userSlice";
import utilsReducer from "@/redux/utilsSlice";

const push = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => "/chats/c1",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));
jest.mock("@/app/providers/SocketProvider", () => ({ useSocket: () => ({ emit: jest.fn() }) }));
jest.mock("@/app/providers/UserProvider", () => ({ useUser: () => ({ userdata: { _id: "me", username: "me" } }) }));
jest.mock("@/lib/toast", () => ({ toast: Object.assign(jest.fn(), { error: jest.fn(), success: jest.fn() }) }));
jest.mock("@/components/ForwardDialog", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/LinkPreview", () => ({ LinkPreview: () => null }));
jest.mock("@/components/Markdown", () => ({ Markdown: ({ children }: { children: string }) => <>{children}</> }));
jest.mock("@/components/chat/ViewOnce", () => ({ ViewOnceBubble: () => null }));
jest.mock("../FilesView", () => ({ MediaCollage: () => null }));
jest.mock("../ReactionsInfo", () => ({ ReactionsInfo: () => null }));

const id = "a".repeat(24);
const offer = (kind: string) => `[x](/ada?ai=${kind}&id=${id})`;

function show(content: string, assistant = true) {
  const message = {
    _id: "m1", chatId: "c1", chatType: "DM", messageType: "Markdown", content, sender: { id: "bot", name: "AI" },
    attachments: [], timestamp: new Date().toISOString(), status: "sent", isRead: {}, reactions: [],
  } as never;
  render(
    <Provider store={configureStore({ reducer: { chat: chatReducer, utils: utilsReducer, user: userReducer } as never })}>
      <AssistantChatContext.Provider value={assistant}>
        <MessageTab message={message} setQuote={jest.fn()} />
      </AssistantChatContext.Provider>
    </Provider>
  );
}
const respond = (ok: boolean, body: unknown) => {
  global.fetch = jest.fn().mockResolvedValue({ ok, json: async () => body }) as never;
};

beforeAll(() => {
  window.matchMedia = ((query: string) =>
    ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }) as unknown as MediaQueryList) as typeof window.matchMedia;
});
beforeEach(() => jest.clearAllMocks());

describe("the assistant's offers", () => {
  it("follows only when tapped, and stays visible under a long reply", async () => {
    respond(true, {});
    show(`${"long ".repeat(100)}\n\n${offer("follow")}`);
    expect(screen.getByRole("button", { name: "Read more" })).toBeTruthy();
    expect(global.fetch).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Follow @ada" }));
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe("/api/follow");
    expect(JSON.parse(init.body)).toMatchObject({ followerId: "me", followedId: id, follow: true });
    await waitFor(() => expect(screen.getByRole("button", { name: "Following @ada" })).toHaveProperty("disabled", true));
  });

  it("says so when a private account has to approve, and when it fails", async () => {
    respond(true, { requested: true });
    show(offer("follow"));
    await userEvent.click(screen.getByRole("button", { name: "Follow @ada" }));
    expect(await screen.findByRole("button", { name: "Requested @ada" })).toBeTruthy();
  });

  it("can be tried again after an error", async () => {
    respond(false, { message: "Read only" });
    show(offer("mute"));
    await userEvent.click(screen.getByRole("button", { name: "Mute @ada" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Read only"));
    expect(screen.getByRole("button", { name: "Mute @ada" })).toHaveProperty("disabled", false);
  });

  it("opens the composer with a drafted post", async () => {
    const got = jest.fn();
    const stop = onComposerPrefill(got);
    show("Here.\n\n[x](/compose/post?ai=post&text=Good%20morning)");
    await userEvent.click(screen.getByRole("button", { name: "Review this post" }));
    stop();
    expect(got).toHaveBeenCalledWith("Good morning");
    expect(push).toHaveBeenCalledWith("/compose/post");
  });

  it("are never buttons in an ordinary person's message", () => {
    show(offer("follow"), false);
    expect(screen.queryByRole("button", { name: "Follow @ada" })).toBeNull();
  });
});
