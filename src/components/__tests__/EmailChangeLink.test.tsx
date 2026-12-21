import { fireEvent, render, screen } from "@testing-library/react";

import EmailChangeLink from "@/components/EmailChangeLink";

let mockQuery = "token=" + "a".repeat(43);
jest.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(mockQuery) }));

const fetchMock = jest.fn();
beforeEach(() => {
  mockQuery = "token=" + "a".repeat(43);
  fetchMock.mockReset();
  global.fetch = fetchMock as never;
});
const reply = (ok: boolean, body: object) => fetchMock.mockResolvedValue({ ok, json: async () => body });

it("changes nothing when the page opens: only the button sends the token", async () => {
  reply(true, { data: { email: "new@example.com", applyAt: Date.now() + 86_400_000 } });
  render(<EmailChangeLink mode="confirm" />);
  expect(fetchMock).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /confirm new email/i }));
  await screen.findByText(/your email changes on/i);
  expect(screen.getByRole("status").textContent).toMatch(/keep signing in with your current email/i);
  expect(fetchMock).toHaveBeenCalledWith("/api/account/email/confirm", expect.objectContaining({ method: "POST", body: JSON.stringify({ token: "a".repeat(43) }) }));
  expect(screen.getByRole("link", { name: /back to sign in/i })).toHaveAttribute("href", "/accounts/login");
});

it("shows why a link was refused", async () => {
  reply(false, { message: "This link is invalid or has expired." });
  render(<EmailChangeLink mode="confirm" />);
  fireEvent.click(screen.getByRole("button", { name: /confirm new email/i }));
  expect((await screen.findByRole("alert")).textContent).toBe("This link is invalid or has expired.");
});

it("cancels from the old address's link and points at a password change", async () => {
  reply(true, { data: { cancelled: true } });
  render(<EmailChangeLink mode="cancel" />);
  fireEvent.click(screen.getByRole("button", { name: /cancel the change/i }));
  await screen.findByText(/the change was cancelled/i);
  expect(fetchMock.mock.calls[0][0]).toBe("/api/account/email/cancel");
  expect(screen.getByRole("link", { name: /change my password/i })).toHaveAttribute("href", "/accounts/forgot-password");
});

it("says so when the link has no token", () => {
  mockQuery = "";
  render(<EmailChangeLink mode="confirm" />);
  expect(screen.getByRole("alert").textContent).toMatch(/incomplete/i);
});
