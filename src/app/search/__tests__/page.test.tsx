import { act, render } from "@testing-library/react";

import SearchPage from "@/app/search/page";

const replace = jest.fn();
let search = "q=jollof";
jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/search",
  useSearchParams: () => new URLSearchParams(search),
}));
const fetchUsers = jest.fn();
jest.mock("@/lib/getStatus", () => ({ fetchUsersSearchPage: (...a: unknown[]) => fetchUsers(...a) }));
let feedProps: { tab: string; onNoPosts: () => void; onTabChange: (t: string) => void };
jest.mock("@/components/CaptionSearchFeed", () => ({
  CaptionSearchFeed: (props: typeof feedProps) => {
    feedProps = props;
    return null;
  },
}));

beforeEach(() => {
  replace.mockReset();
  fetchUsers.mockReset();
  search = "q=jollof";
});

const flush = () => act(async () => {});

it("opens the People tab when no post matches but people do", async () => {
  fetchUsers.mockResolvedValue({ data: [{ _id: "u1" }] });
  render(<SearchPage />);
  act(() => feedProps.onNoPosts());
  await flush();
  expect(fetchUsers).toHaveBeenCalledWith("jollof", 0, 1);
  expect(replace).toHaveBeenCalledWith("/search?q=jollof&tab=people");
});

it("stays on Posts when nobody matches either", async () => {
  fetchUsers.mockResolvedValue({ data: [] });
  render(<SearchPage />);
  act(() => feedProps.onNoPosts());
  await flush();
  expect(replace).not.toHaveBeenCalled();
});

it("never overrides a tab the address or the person chose", async () => {
  search = "q=jollof&tab=posts";
  fetchUsers.mockResolvedValue({ data: [{ _id: "u1" }] });
  render(<SearchPage />);
  act(() => feedProps.onNoPosts());
  await flush();
  expect(fetchUsers).not.toHaveBeenCalled();
  expect(replace).not.toHaveBeenCalled();
});

it("records an explicit pick in the address", () => {
  render(<SearchPage />);
  act(() => feedProps.onTabChange("posts"));
  expect(replace).toHaveBeenCalledWith("/search?q=jollof&tab=posts");
});
