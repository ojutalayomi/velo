import { configureStore } from "@reduxjs/toolkit";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";

import NewChatPanel from "@/components/compose/NewChatPanel";
import NewGroupPanel from "@/components/compose/NewGroupPanel";
import { fetchUsersSearchPage } from "@/lib/getStatus";
import chatReducer, { setConversations } from "@/redux/chatSlice";
import navigationReducer from "@/redux/navigationSlice";

const mockReplace = jest.fn();
const mockPush = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ replace: mockReplace, push: mockPush }) }));
jest.mock("@/app/providers/UserProvider", () => ({
  useUser: () => ({ userdata: { _id: "me", name: "Me Myself", username: "me", displayPicture: "" } }),
}));
jest.mock("@/hooks/useFileStorage", () => ({
  useGlobalFileStorage: () => ({ setGroupDisplayPicture: jest.fn() }),
}));
jest.mock("@/lib/toast", () => ({ toast: { error: jest.fn() } }));
jest.mock("@/lib/getStatus", () => ({ fetchUsersSearchPage: jest.fn() }));

const search = fetchUsersSearchPage as jest.Mock;

const dm = (id: string, other: string, name: string) => ({
  id,
  type: "DM",
  name,
  participants: ["me", other],
  displayPicture: "",
  verified: false,
  deleted: false,
  lastUpdated: "2026-06-10T10:00:00.000Z",
  profiles: { [other]: { name, username: name.toLowerCase(), displayPicture: "", verified: false } },
});

function setup(ui: React.ReactElement) {
  const store = configureStore({ reducer: { chat: chatReducer, navigation: navigationReducer } as never });
  store.dispatch(setConversations([dm("c-ada", "ada", "Ada"), dm("c-bo", "bo", "Bola")] as never));
  render(<Provider store={store}>{ui}</Provider>);
  return store;
}

beforeEach(() => {
  jest.clearAllMocks();
  search.mockResolvedValue({ data: [], pagination: { skip: 0, limit: 15, hasMore: false } });
});

describe("new chat panel", () => {
  it("offers a new group, your own space and the people you talked to", () => {
    const onNewGroup = jest.fn();
    setup(<NewChatPanel onClose={jest.fn()} onNewGroup={onNewGroup} />);

    expect(screen.getByText("Message yourself")).toBeInTheDocument();
    expect(screen.getByText("Recent")).toBeInTheDocument();
    expect(screen.getByText("Ada")).toBeInTheDocument();
    expect(screen.getByText("Bola")).toBeInTheDocument();
  });

  it("opens the chat you already have with a recent person", async () => {
    setup(<NewChatPanel onClose={jest.fn()} onNewGroup={jest.fn()} />);
    await userEvent.click(screen.getByText("Ada"));
    expect(mockReplace).toHaveBeenCalledWith("/chats/c-ada");
  });

  it("opens your own space", async () => {
    setup(<NewChatPanel onClose={jest.fn()} onNewGroup={jest.fn()} />);
    await userEvent.click(screen.getByText("Message yourself"));
    expect(mockReplace).toHaveBeenCalledWith("/chats/me");
  });

  it("goes to the group form from the New group row", async () => {
    const onNewGroup = jest.fn();
    setup(<NewChatPanel onClose={jest.fn()} onNewGroup={onNewGroup} />);
    await userEvent.click(screen.getByText("New group"));
    expect(onNewGroup).toHaveBeenCalled();
  });

  it("finds someone new and starts a chat with them", async () => {
    search.mockResolvedValue({
      data: [{ _id: "zed", name: "Zed Zee", username: "zed" }],
      pagination: { skip: 0, limit: 15, hasMore: false },
    });
    setup(<NewChatPanel onClose={jest.fn()} onNewGroup={jest.fn()} />);

    await userEvent.type(screen.getByRole("searchbox"), "zed");
    await userEvent.click(await screen.findByText("Zed Zee"));

    expect(search).toHaveBeenCalledWith("zed", 0, 15);
    expect(mockReplace).toHaveBeenCalledWith("/chats/new?otherId=zed");
  });

  it("says so when nobody is found", async () => {
    setup(<NewChatPanel onClose={jest.fn()} onNewGroup={jest.fn()} />);
    await userEvent.type(screen.getByRole("searchbox"), "nobody");
    expect(await screen.findByText(/No one found for “nobody”/)).toBeInTheDocument();
  });

  it("closes from the back button", async () => {
    const onClose = jest.fn();
    setup(<NewChatPanel onClose={onClose} onNewGroup={jest.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe("new group panel", () => {
  const next = () => screen.getByRole("button", { name: /^Next/ });

  it("needs at least one other person before it can go on", async () => {
    setup(<NewGroupPanel onClose={jest.fn()} />);
    expect(next()).toBeDisabled();

    await userEvent.click(screen.getByRole("checkbox", { name: /Ada/ }));
    expect(screen.getByRole("checkbox", { name: /Ada/ })).toHaveAttribute("aria-checked", "true");
    expect(next()).toBeEnabled();

    await userEvent.click(screen.getByRole("checkbox", { name: /Ada/ }));
    expect(next()).toBeDisabled();
  });

  it("lets you remove someone you added from the strip above the list", async () => {
    setup(<NewGroupPanel onClose={jest.fn()} />);
    await userEvent.click(screen.getByRole("checkbox", { name: /Ada/ }));
    const strip = screen.getByRole("list", { name: "Added people" });

    await userEvent.click(within(strip).getByRole("button", { name: "Remove Ada" }));

    expect(screen.queryByRole("list", { name: "Added people" })).not.toBeInTheDocument();
  });

  it("asks for a name, then finishes the group on the chat screen with everyone in it", async () => {
    const store = setup(<NewGroupPanel onClose={jest.fn()} />);
    await userEvent.click(screen.getByRole("checkbox", { name: /Ada/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: /Bola/ }));
    await userEvent.click(next());

    const create = screen.getByRole("button", { name: "Create group" });
    expect(create).toBeDisabled();
    expect(screen.getByText("3 members")).toBeInTheDocument();

    await userEvent.type(screen.getByPlaceholderText("What is this group about?"), "Cats & Dogs");
    await userEvent.type(screen.getByPlaceholderText("Tell people what to expect"), "weekly chat");
    await userEvent.click(create);

    const url = mockReplace.mock.calls[0][0] as string;
    const params = new URL(url, "http://x").searchParams;
    expect(url.startsWith("/chats/new?")).toBe(true);
    expect(params.get("type")).toBe("group");
    expect(params.get("groupName")).toBe("Cats & Dogs");
    expect(params.get("groupDescription")).toBe("weekly chat");
    expect(
      (store.getState() as { chat: { newGroupMembers: { _id: string }[] } }).chat.newGroupMembers.map((m) => m._id)
    ).toEqual(["me", "ada", "bo"]);
  });

  it("goes back from the details to the people without losing them", async () => {
    setup(<NewGroupPanel onClose={jest.fn()} />);
    await userEvent.click(screen.getByRole("checkbox", { name: /Ada/ }));
    await userEvent.click(next());
    await userEvent.click(screen.getByRole("button", { name: "Back" }));

    await waitFor(() => expect(screen.getByRole("checkbox", { name: /Ada/ })).toHaveAttribute("aria-checked", "true"));
  });
});
