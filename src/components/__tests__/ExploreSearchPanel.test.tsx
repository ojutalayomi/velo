import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { ExploreSearchPanel } from "@/components/ExploreSearchPanel";

const push = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
jest.mock("@/lib/getStatus", () => ({
  fetchUsersSearchPage: jest.fn().mockResolvedValue({ data: [], pagination: { skip: 0, limit: 15, hasMore: false } }),
}));

beforeEach(() => push.mockReset());

const typeIn = async (text: string) => {
  render(<ExploreSearchPanel variant="explore" />);
  const input = screen.getByPlaceholderText("Search");
  await userEvent.click(input);
  await userEvent.type(input, text);
};

describe("ExploreSearchPanel", () => {
  it("offers to search posts, not only people", async () => {
    await typeIn("lagos food");
    await userEvent.click(await screen.findByText(/Search posts for/));
    expect(push).toHaveBeenCalledWith("/search?q=lagos%20food");
  });

  it("offers a hashtag for a single word and opens it", async () => {
    await typeIn("jollof");
    await userEvent.click(await screen.findByText("#jollof"));
    expect(push).toHaveBeenCalledWith("/hashtag/jollof");
  });

  it("does not offer a hashtag for several words", async () => {
    await typeIn("lagos food");
    await screen.findByText(/Search posts for/);
    expect(screen.queryByText(/^#/)).toBeNull();
  });

  it("still lists people", async () => {
    await typeIn("ay");
    expect(await screen.findByText("People")).toBeInTheDocument();
  });
});
