import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { EmailChangeSetting } from "@/components/settings/EmailChangeSetting";

jest.mock("@/lib/toast", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("usehooks-ts", () => ({ useMediaQuery: () => false }));

const fetchMock = jest.fn();
type Status = { allowed: boolean; blocker: string | null; twoFactor: boolean; pending: null | { newEmail: string; held: boolean; expiresAt?: number; applyAt?: number } };
const OK: Status = { allowed: true, blocker: null, twoFactor: false, pending: null };

function api(status: Status, post: { ok: boolean; body: object } = { ok: true, body: {} }) {
  fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") return { ok: post.ok, json: async () => post.body };
    if (init?.method === "DELETE") return { ok: true, json: async () => ({}) };
    return { ok: true, json: async () => ({ data: status }) };
  });
}
beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as never;
});

it("offers Change when allowed, and sends the new address with the password", async () => {
  api(OK);
  render(<EmailChangeSetting email="old@example.com" />);
  fireEvent.click(await screen.findByRole("button", { name: "Change" }));
  fireEvent.change(screen.getByLabelText("New email"), { target: { value: "new@example.com" } });
  fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "pw" } });
  expect(screen.queryByLabelText("Authentication code")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /send confirmation link/i }));
  await waitFor(() => {
    const post = fetchMock.mock.calls.find((c) => c[1]?.method === "POST");
    expect(JSON.parse(post![1].body)).toEqual({ newEmail: "new@example.com", password: "pw" });
  });
});

it("asks for a code when two-factor is on, and does not submit the profile form around it", async () => {
  api({ ...OK, twoFactor: true });
  const outer = jest.fn((e: React.FormEvent) => e.preventDefault());
  render(<form onSubmit={outer}><EmailChangeSetting email="old@example.com" /></form>);
  fireEvent.click(await screen.findByRole("button", { name: "Change" }));
  fireEvent.change(screen.getByLabelText("New email"), { target: { value: "new@example.com" } });
  fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "pw" } });
  fireEvent.change(screen.getByLabelText("Authentication code"), { target: { value: "123456" } });
  fireEvent.click(screen.getByRole("button", { name: /send confirmation link/i }));
  await waitFor(() => expect(fetchMock.mock.calls.some((c) => c[1]?.method === "POST")).toBe(true));
  expect(outer).not.toHaveBeenCalled();
});

it("shows the server's reason and keeps the form open", async () => {
  api(OK, { ok: false, body: { message: "That password isn't right." } });
  render(<EmailChangeSetting email="old@example.com" />);
  fireEvent.click(await screen.findByRole("button", { name: "Change" }));
  fireEvent.change(screen.getByLabelText("New email"), { target: { value: "new@example.com" } });
  fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "bad" } });
  fireEvent.click(screen.getByRole("button", { name: /send confirmation link/i }));
  expect((await screen.findByRole("alert")).textContent).toBe("That password isn't right.");
});

it("says so, with no button, when an admin turned changes off", async () => {
  api({ ...OK, allowed: false });
  render(<EmailChangeSetting email="old@example.com" />);
  expect(await screen.findByText(/turned off right now/i)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
});

it("explains why a Google account cannot change it", async () => {
  api({ ...OK, blocker: "Your email is tied to your Google sign-in, so it can't be changed here." });
  render(<EmailChangeSetting email="old@example.com" />);
  expect(await screen.findByText(/tied to your Google sign-in/i)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
});

it("shows a waiting request and lets the owner cancel it", async () => {
  api({ ...OK, pending: { newEmail: "new@example.com", held: false, expiresAt: Date.now() + 1000 } });
  render(<EmailChangeSetting email="old@example.com" />);
  expect(await screen.findByText("new@example.com")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(fetchMock.mock.calls.some((c) => c[1]?.method === "DELETE")).toBe(true));
});

it("shows a change on hold with the day it takes effect, and still lets the owner cancel it", async () => {
  api({ ...OK, pending: { newEmail: "new@example.com", held: true, applyAt: Date.now() + 86_400_000 } });
  render(<EmailChangeSetting email="old@example.com" />);
  expect(await screen.findByText(/will change to/i)).toBeInTheDocument();
  expect(screen.getByText(/keep signing in with old@example.com/i)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(fetchMock.mock.calls.some((c) => c[1]?.method === "DELETE")).toBe(true));
});
