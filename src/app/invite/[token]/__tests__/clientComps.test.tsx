import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import InviteJoin from "@/app/invite/[token]/clientComps";

const previewInvite = jest.fn();
const joinInvite = jest.fn();
const replace = jest.fn();
let userdata: Record<string, unknown>;

jest.mock("@/lib/class/chatSystem", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    previewInvite: (...a: unknown[]) => previewInvite(...a),
    joinInvite: (...a: unknown[]) => joinInvite(...a),
  })),
}));
jest.mock("@/lib/class/ChatRepository", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("@/app/providers/UserProvider", () => ({ useUser: () => ({ userdata, loading: false }) }));
jest.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: jest.fn() }) }));
jest.mock("@/redux/hooks", () => ({ useAppDispatch: () => jest.fn() }));
jest.mock("@/redux/chatSlice", () => ({ fetchChats: jest.fn().mockResolvedValue(undefined) }));
jest.mock("@/lib/toast", () => ({ toast: Object.assign(jest.fn(), { error: jest.fn(), success: jest.fn() }) }));

beforeEach(() => {
  jest.clearAllMocks();
  previewInvite.mockResolvedValue({ valid: true, chatId: "g1", name: "Book club", displayPicture: "", memberCount: 7, isMember: false });
  joinInvite.mockResolvedValue({ chatId: "g1", alreadyMember: false });
});

describe("joining a group through an invite link", () => {
  it("joins in one tap for an account that isn't private", async () => {
    userdata = { _id: "u1", isPrivate: false };
    render(<InviteJoin token="t" />);
    await userEvent.click(await screen.findByRole("button", { name: "Join group" }));
    await waitFor(() => expect(joinInvite).toHaveBeenCalledWith("t"));
    expect(screen.queryByText(/Your account is private/)).not.toBeInTheDocument();
  });

  it("asks a private account first, and joins only after 'Join anyway'", async () => {
    userdata = { _id: "u1", isPrivate: true };
    render(<InviteJoin token="t" />);
    await userEvent.click(await screen.findByRole("button", { name: "Join group" }));

    expect(joinInvite).not.toHaveBeenCalled();
    expect(screen.getByText(/Your account is private\. Everyone in this group will see your name, username and profile picture/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Join anyway" }));
    await waitFor(() => expect(joinInvite).toHaveBeenCalledWith("t"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/chats/group/g1"));
  });

  it("lets a private account change their mind", async () => {
    userdata = { _id: "u1", isPrivate: true };
    render(<InviteJoin token="t" />);
    await userEvent.click(await screen.findByRole("button", { name: "Join group" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(joinInvite).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Join group" })).toBeInTheDocument();
    expect(screen.queryByText(/Your account is private/)).not.toBeInTheDocument();
  });

  it("does not ask someone who is already a member", async () => {
    userdata = { _id: "u1", isPrivate: true };
    previewInvite.mockResolvedValue({ valid: true, chatId: "g1", name: "Book club", displayPicture: "", memberCount: 7, isMember: true });
    render(<InviteJoin token="t" />);
    expect(await screen.findByRole("button", { name: "Open group" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Join group" })).not.toBeInTheDocument();
  });
});
