import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { ChatLockSetting } from "@/components/chat-settings/ChatLockSetting";
import { CHAT_LOCK_IDLE_MS } from "@/lib/chatLock";
import {
  isChatLocked,
  openChat,
  resetChatLockStore,
  setChatLockEnabled,
  setChatLockUser,
} from "@/lib/chatLockStore";

import { ChatLockGate } from "../ChatLockGate";

jest.mock("@/app/providers/UserProvider", () => ({ useUser: () => ({ userdata: { _id: "u1" } }) }));
jest.mock("@/lib/toast", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
const mockVerify = jest.fn();
jest.mock("@/lib/chatLockClient", () => ({ verifyWithPasskey: () => mockVerify() }));
const mockList = jest.fn();
jest.mock("@/lib/passkey-client", () => ({ listPasskeys: () => mockList() }));

beforeEach(() => {
  localStorage.clear();
  resetChatLockStore();
  setChatLockUser("u1");
  mockVerify.mockReset();
  mockList.mockResolvedValue({ success: true, passkeys: [{ id: "k" }] });
});

describe("ChatLockGate", () => {
  it("renders nothing for a chat without the lock", () => {
    render(<ChatLockGate chatId="c1" />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("covers a locked chat and opens it with the passkey", async () => {
    setChatLockEnabled("c1", true);
    mockVerify.mockResolvedValue({ ok: true });
    render(<ChatLockGate chatId="c1" name="Ada" />);

    expect(screen.getByRole("dialog", { name: "Chat locked" })).toBeTruthy();
    expect(screen.getByText("Ada is locked")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Unlock with passkey" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(isChatLocked("c1")).toBe(false);
  });

  it("stays locked and says why when verification fails; says nothing when cancelled", async () => {
    setChatLockEnabled("c1", true);
    mockVerify.mockResolvedValueOnce({ ok: false, message: "Verification failed" });
    render(<ChatLockGate chatId="c1" />);
    fireEvent.click(screen.getByRole("button", { name: "Unlock with passkey" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Verification failed");

    mockVerify.mockResolvedValueOnce({ ok: false, message: "Cancelled", cancelled: true });
    fireEvent.click(screen.getByRole("button", { name: "Unlock with passkey" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("locks again after five idle minutes", () => {
    jest.useFakeTimers();
    try {
      setChatLockEnabled("c1", true);
      openChat("c1", Date.now());
      render(<ChatLockGate chatId="c1" />);
      expect(screen.queryByRole("dialog")).toBeNull();

      act(() => {
        jest.advanceTimersByTime(CHAT_LOCK_IDLE_MS + 16000);
      });
      expect(screen.getByRole("dialog")).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it("locks again when the person leaves the chat", () => {
    setChatLockEnabled("c1", true);
    openChat("c1");
    const view = render(<ChatLockGate chatId="c1" />);
    expect(isChatLocked("c1")).toBe(false);
    view.unmount();
    expect(isChatLocked("c1")).toBe(true);
  });
});

describe("ChatLockSetting", () => {
  it("turns the lock on without a prompt and leaves the chat open", async () => {
    render(<ChatLockSetting chatId="c1" />);
    const toggle = (await screen.findByRole("checkbox")) as HTMLInputElement;
    await waitFor(() => expect(toggle.disabled).toBe(false));
    fireEvent.click(toggle);
    expect(mockVerify).not.toHaveBeenCalled();
    expect(localStorage.getItem("velo:locked-chats:u1")).toBe('["c1"]');
    expect(isChatLocked("c1")).toBe(false);
  });

  it("needs the passkey to turn it off", async () => {
    setChatLockEnabled("c1", true);
    mockVerify.mockResolvedValueOnce({ ok: false, message: "Verification failed" });
    render(<ChatLockSetting chatId="c1" />);
    const toggle = (await screen.findByRole("checkbox")) as HTMLInputElement;
    fireEvent.click(toggle);
    await waitFor(() => expect(mockVerify).toHaveBeenCalledTimes(1));
    expect(localStorage.getItem("velo:locked-chats:u1")).toBe('["c1"]');

    mockVerify.mockResolvedValueOnce({ ok: true });
    fireEvent.click(toggle);
    await waitFor(() => expect(localStorage.getItem("velo:locked-chats:u1")).toBe("[]"));
  });

  it("can't be turned on without a passkey", async () => {
    mockList.mockResolvedValue({ success: true, passkeys: [] });
    render(<ChatLockSetting chatId="c1" />);
    expect(await screen.findByText(/Add a passkey/)).toBeTruthy();
    expect((screen.getByRole("checkbox") as HTMLInputElement).disabled).toBe(true);
  });
});
