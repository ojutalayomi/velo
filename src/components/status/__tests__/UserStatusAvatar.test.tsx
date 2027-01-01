import { configureStore } from "@reduxjs/toolkit";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";

import { UserStatusAvatar } from "@/components/status/UserStatusAvatar";
import type { StatusClient, StatusGroup } from "@/lib/types/status";
import statusReducer, { setStatusGroups } from "@/redux/statusSlice";

jest.mock("usehooks-ts", () => ({ useMediaQuery: () => false }));
const viewerProps = jest.fn();
const onRow = jest.fn();
jest.mock("@/components/status/StatusViewer", () => ({
  StatusViewer: (props: { groups: StatusGroup[]; initialStatusIndex: number; onClose: () => void }) => {
    viewerProps(props);
    return (
      <div role="dialog" aria-label="Status viewer">
        {props.groups[0].user.name}
        <button onClick={props.onClose}>Close viewer</button>
      </div>
    );
  },
}));

const status = (id: string, viewed: boolean): StatusClient => ({
  _id: id,
  userId: "ada",
  mediaUrl: "",
  mediaKey: "",
  mediaType: "text",
  caption: "",
  text: "hello",
  createdAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  visibility: "everyone",
  mentions: [],
  viewed,
  viewers: [],
  viewCount: 0,
  likeCount: 0,
  liked: false,
});
const groupOf = (statuses: StatusClient[]): StatusGroup => ({
  user: { _id: "ada", name: "Ada Obi", username: "ada", displayPicture: "", verified: false },
  statuses,
  hasUnviewed: statuses.some((s) => !s.viewed),
  latestAt: new Date().toISOString(),
});

const renderAvatar = (groups: StatusGroup[], userId: string | undefined, onClick = jest.fn()) => {
  const store = configureStore({ reducer: { status: statusReducer } });
  store.dispatch(setStatusGroups(groups));
  render(
    <Provider store={store}>
      <div onClick={onRow} onTouchStart={onRow}>
        <UserStatusAvatar userId={userId} name="Ada Obi" src="" onClick={onClick} />
      </div>
    </Provider>
  );
  return { onClick };
};
const setup = (groups: StatusGroup[], onClick = jest.fn()) => renderAvatar(groups, "ada", onClick);

beforeEach(() => jest.clearAllMocks());

describe("UserStatusAvatar", () => {
  it("is a plain avatar for someone with no status: it runs onClick and opens no viewer", async () => {
    const { onClick } = setup([]);
    const button = screen.getByRole("button", { name: "Ada Obi's info" });
    expect(button.firstElementChild).not.toHaveClass("ring-2");
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is a plain avatar when it doesn't know who it is for", () => {
    renderAvatar([groupOf([status("s1", false)])], undefined);
    expect(screen.getByRole("button", { name: "Ada Obi's info" })).toBeInTheDocument();
  });

  it("ignores other people's statuses", () => {
    const other = groupOf([status("s1", false)]);
    other.user = { ...other.user, _id: "someone-else" };
    setup([other]);
    expect(screen.getByRole("button", { name: "Ada Obi's info" })).toBeInTheDocument();
  });

  it("has a brand ring and says 'new' while there is a status you haven't seen", () => {
    setup([groupOf([status("s1", true), status("s2", false)])]);
    const button = screen.getByRole("button", { name: "View Ada Obi's status (new)" });
    expect(button.firstElementChild).toHaveClass("ring-2", "ring-brand");
  });

  it("has a grey ring once everything has been seen", () => {
    setup([groupOf([status("s1", true)])]);
    const button = screen.getByRole("button", { name: "Ada Obi's status and info" });
    expect(button.firstElementChild).toHaveClass("ring-2", "ring-muted-foreground/40");
    expect(button.firstElementChild).not.toHaveClass("ring-brand");
  });

  it("opens their status at the first one you haven't seen, and doesn't run onClick", async () => {
    const { onClick } = setup([groupOf([status("s1", true), status("s2", false), status("s3", false)])]);
    await userEvent.click(screen.getByRole("button", { name: "View Ada Obi's status (new)" }));
    expect(screen.getByRole("dialog", { name: "Status viewer" })).toHaveTextContent("Ada Obi");
    expect(viewerProps).toHaveBeenLastCalledWith(expect.objectContaining({ initialStatusIndex: 1 }));
    expect(onClick).not.toHaveBeenCalled();
    expect(onRow).not.toHaveBeenCalled();
  });

  it("asks once all has been seen, and opens the profile only when that is chosen", async () => {
    const { onClick } = setup([groupOf([status("s1", true)])]);
    await userEvent.click(screen.getByRole("button", { name: "Ada Obi's status and info" }));
    expect(viewerProps).not.toHaveBeenCalled();
    expect(onClick).not.toHaveBeenCalled();
    const choice = screen.getByRole("button", { name: "View profile" });
    fireEvent.touchStart(choice);
    await userEvent.click(choice);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(viewerProps).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "View status" })).toBeNull();
    expect(onRow).not.toHaveBeenCalled(); // the chat behind it stays closed
  });

  it("starts from the first one when all have been seen, and closes", async () => {
    setup([groupOf([status("s1", true), status("s2", true)])]);
    await userEvent.click(screen.getByRole("button", { name: "Ada Obi's status and info" }));
    await userEvent.click(screen.getByRole("button", { name: "View status" }));
    expect(viewerProps).toHaveBeenLastCalledWith(expect.objectContaining({ initialStatusIndex: 0 }));
    await userEvent.click(screen.getByRole("button", { name: "Close viewer" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
