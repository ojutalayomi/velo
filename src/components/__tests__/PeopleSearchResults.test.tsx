import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { PeopleSearchResults } from "@/components/PeopleSearchResults";

const fetchUsers = jest.fn();
jest.mock("@/lib/getStatus", () => ({ fetchUsersSearchPage: (...a: unknown[]) => fetchUsers(...a) }));

const user = (n: number) => ({ _id: `u${n}`, username: `user${n}`, name: `User ${n}`, displayPicture: "", verified: false });

beforeEach(() => fetchUsers.mockReset());

it("lists matching people as links to their profiles", async () => {
  fetchUsers.mockResolvedValue({ data: [user(1), user(2)], pagination: { skip: 0, limit: 20, hasMore: false } });
  render(<PeopleSearchResults query="user" />);
  expect(await screen.findByText("User 1")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /User 2/ })).toHaveAttribute("href", "/user2");
  expect(fetchUsers).toHaveBeenCalledWith("user", 0, 20);
});

it("loads the next page and appends it", async () => {
  fetchUsers
    .mockResolvedValueOnce({ data: [user(1)], pagination: { skip: 0, limit: 20, hasMore: true } })
    .mockResolvedValueOnce({ data: [user(2)], pagination: { skip: 20, limit: 20, hasMore: false } });
  render(<PeopleSearchResults query="user" />);
  await userEvent.click(await screen.findByRole("button", { name: "Load more" }));
  expect(await screen.findByText("User 2")).toBeInTheDocument();
  expect(screen.getByText("User 1")).toBeInTheDocument();
  expect(fetchUsers).toHaveBeenLastCalledWith("user", 20, 20);
  expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
});

it("says so when nobody matches, and when the request fails", async () => {
  fetchUsers.mockResolvedValueOnce({ data: [], pagination: { skip: 0, limit: 20, hasMore: false } });
  const { unmount } = render(<PeopleSearchResults query="zzz" />);
  expect(await screen.findByText("No people found")).toBeInTheDocument();
  unmount();
  fetchUsers.mockRejectedValueOnce(new Error("x"));
  render(<PeopleSearchResults query="zzz" />);
  expect(await screen.findByText("Something went wrong")).toBeInTheDocument();
});

it("asks for a query instead of searching when it is empty", () => {
  render(<PeopleSearchResults query="  " />);
  expect(screen.getByText(/Enter a name or username/)).toBeInTheDocument();
  expect(fetchUsers).not.toHaveBeenCalled();
});
