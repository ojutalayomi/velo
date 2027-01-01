import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";

import { VerifiedBadge } from "@/components/VerifiedBadge";

let mockPhone = false;
jest.mock("usehooks-ts", () => ({ useMediaQuery: () => mockPhone }));
jest.mock("@/components/VerificationComponent", () => ({ Statuser: () => <svg /> }));
jest.mock("@/components/ui/drawer", () => {
  const Box = ({ children }: { children: React.ReactNode }) => <div>{children}</div>;
  const Drawer = ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div data-testid="drawer">{children}</div> : null);
  return { Drawer, DrawerContent: Box, DrawerDescription: Box, DrawerHeader: Box, DrawerTitle: Box };
});

const about = {
  name: "OyaGist", username: "oyagist", type: "Organization", since: "2026-12-31T09:00:00.000Z",
  reviewed: true, organization: true, affiliateCount: 2,
};
const answer = (status: number, body: object) => {
  global.fetch = jest.fn(async () => ({ ok: status === 200, status, json: async () => body })) as never;
};
const onCard = jest.fn();
const open = () => {
  render(
    <div onClick={onCard}>
      <VerifiedBadge userId="u1" name="OyaGist" />
    </div>
  );
  expect(global.fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "About OyaGist's verified badge" }));
};
beforeEach(() => {
  mockPhone = false;
  onCard.mockReset();
});

it("opens with the type, the date and the affiliates, without opening the post behind it", async () => {
  answer(200, { data: about });
  open();
  expect(await screen.findByText("Organization")).toBeInTheDocument();
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(screen.getByText(/2026/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "See all 2 people listed" })).toHaveAttribute("href", "/oyagist/affiliates");
  fireEvent.click(screen.getByText("Organization"));
  expect(onCard).not.toHaveBeenCalled();
});

it("is a card beside the badge on a larger screen: nothing is dimmed, and the badge closes it again", async () => {
  answer(200, { data: about });
  open();
  await screen.findByText("Verified since");
  expect(document.querySelector("[data-slot$=overlay], .fixed.inset-0")).toBeNull();
  const badge = screen.getByRole("button", { name: "About OyaGist's verified badge" });
  expect(badge).toHaveAttribute("aria-expanded", "true");
  fireEvent.click(badge);
  await waitFor(() => expect(screen.queryByText("Verified since")).toBeNull());
});

it("is a drawer on a phone", async () => {
  mockPhone = true;
  answer(200, { data: about });
  open();
  await screen.findByText("Verified since");
  expect(screen.getByTestId("drawer")).toHaveTextContent("Organization");
});

it("makes no claims it can't back for an old badge", async () => {
  answer(200, { data: { ...about, type: "Individual", organization: false, since: null, reviewed: false, affiliateCount: undefined } });
  open();
  expect(await screen.findByText("Before we kept dates")).toBeInTheDocument();
  expect(screen.queryByText(/reviewed an application/)).toBeNull();
});

it("says so when the badge is gone or the request fails", async () => {
  answer(404, { message: "This account isn't verified right now." });
  open();
  expect(await screen.findByRole("alert")).toHaveTextContent("isn't verified right now");
});
