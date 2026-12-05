import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import ShareReelDialog from "@/components/ShareReelDialog";
import { sendReelToChats } from "@/lib/reelShareApi";
import { toast } from "@/lib/toast";

let mockState: unknown;

jest.mock("@/lib/toast", () => ({ toast: { error: jest.fn(), success: jest.fn(), warning: jest.fn() } }));
jest.mock("@/lib/reelShareApi", () => ({ sendReelToChats: jest.fn() }));
jest.mock("react-redux", () => ({ useSelector: (fn: (s: unknown) => unknown) => fn(mockState) }));
jest.mock("@/app/providers/UserProvider", () => ({ useUser: () => ({ userdata: { _id: "me" } }) }));

const chat = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  adminIds: [],
  lastUpdated: "2026-01-01",
  displayPicture: "",
  ...extra,
});

beforeAll(() => {
  window.matchMedia = ((q: string) =>
    ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) as unknown as MediaQueryList) as typeof window.matchMedia;
});

beforeEach(() => {
  jest.clearAllMocks();
  mockState = {
    chat: {
      conversations: [
        chat("c1", "Ada", { lastUpdated: "2026-03-01" }),
        chat("c2", "Bola", { lastUpdated: "2026-02-01" }),
        chat("c3", "Gone", { deleted: true }),
        chat("c4", "Announcements", { onlyAdminsCanSend: true, adminIds: ["boss"] }),
        chat("c5", "Staff", { onlyAdminsCanSend: true, adminIds: ["me"] }),
      ],
    },
  };
});

function setup() {
  const onOpenChange = jest.fn();
  render(<ShareReelDialog postId="p1" open onOpenChange={onOpenChange} />);
  return onOpenChange;
}

const sendButton = () => screen.getByRole("button", { name: /^Send/ });
// A row's name starts with the avatar's initials ("ADAda"), so match the end of it.
const row = (name: string) => screen.getByRole("button", { name: new RegExp(`${name}$`) });

describe("ShareReelDialog", () => {
  it("lists the chats you can post in, newest first, without deleted ones or admin-only ones you're not admin of", () => {
    setup();
    const rows = screen.getAllByRole("button", { pressed: false }).map((b) => b.querySelector("span.truncate")?.textContent);
    expect(rows).toEqual(["Ada", "Bola", "Staff"]);
    expect(sendButton()).toBeDisabled();
  });

  it("filters by name", async () => {
    setup();
    await userEvent.type(screen.getByLabelText("Search chats"), "bol");
    expect(row("Bola")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Ada$/ })).toBeNull();
  });

  it("sends the reel to the chosen chats, then says so and closes", async () => {
    (sendReelToChats as jest.Mock).mockResolvedValue({ ok: true, sent: 2, failed: [] });
    const onOpenChange = setup();
    await userEvent.click(row("Ada"));
    await userEvent.click(row("Bola"));
    await userEvent.click(screen.getByRole("button", { name: "Send (2)" }));

    await waitFor(() => expect(sendReelToChats).toHaveBeenCalledWith("p1", ["c1", "c2"]));
    expect(toast.success).toHaveBeenCalledWith("Reel sent to 2 chats");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("says 'Reel sent' for one chat", async () => {
    (sendReelToChats as jest.Mock).mockResolvedValue({ ok: true, sent: 1, failed: [] });
    setup();
    await userEvent.click(row("Ada"));
    await userEvent.click(sendButton());
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Reel sent"));
  });

  it("can pick an already chosen chat again to take it back", async () => {
    setup();
    await userEvent.click(row("Ada"));
    expect(sendButton()).toHaveTextContent("Send (1)");
    await userEvent.click(row("Ada"));
    expect(sendButton()).toBeDisabled();
  });

  it("stops at five chats", async () => {
    mockState = { chat: { conversations: Array.from({ length: 6 }, (_, i) => chat(`c${i}`, `Chat ${i}`)) } };
    setup();
    for (let i = 0; i < 6; i++) await userEvent.click(row(`Chat ${i}`));
    expect(toast.error).toHaveBeenCalledWith("You can send to up to 5 chats at once");
    expect(sendButton()).toHaveTextContent("Send (5)");
  });

  it("warns when some chats were left out, and still closes", async () => {
    (sendReelToChats as jest.Mock).mockResolvedValue({ ok: true, sent: 1, failed: [{ chatId: "c2", error: "Only admins can send messages in this chat" }] });
    const onOpenChange = setup();
    await userEvent.click(row("Ada"));
    await userEvent.click(row("Bola"));
    await userEvent.click(sendButton());

    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith("Sent, but 1 chat failed", {
        description: "Only admins can send messages in this chat",
      })
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("stays open with the reason when nothing went through, so it can be tried again", async () => {
    (sendReelToChats as jest.Mock).mockResolvedValue({ ok: false, message: "Only public posts can be shared" });
    const onOpenChange = setup();
    await userEvent.click(row("Ada"));
    await userEvent.click(sendButton());

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Only public posts can be shared"));
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(sendButton()).toBeEnabled();
  });

  it("closes from Cancel without sending", async () => {
    const onOpenChange = setup();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(sendReelToChats).not.toHaveBeenCalled();
  });
});
