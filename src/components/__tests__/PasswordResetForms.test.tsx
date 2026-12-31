import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import ForgotPassword from "@/components/ForgotPassword";
import ResetPassword from "@/components/ResetPassword";

let mockQuery = "token=" + "a".repeat(43);
jest.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(mockQuery) }));

const fetchMock = jest.fn();
beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as never;
  mockQuery = "token=" + "a".repeat(43);
});

const reply = (ok: boolean, body: object) => fetchMock.mockResolvedValue({ ok, json: async () => body });
/** The reset page asks `/check` first, then submits: answer each by its URL. */
const resetApi = (check: { ok: boolean; body: object } | "offline", submit: { ok: boolean; body: object } = { ok: true, body: {} }) =>
  fetchMock.mockImplementation(async (url: string) => {
    const r = url.endsWith("/check") ? check : submit;
    if (r === "offline") throw new Error("offline");
    return { ok: r.ok, json: async () => r.body };
  });
const VALID = { ok: true, body: { valid: true } };

describe("ForgotPassword", () => {
  it("posts the email to our own endpoint and shows the neutral answer", async () => {
    reply(true, { message: "If an account uses that email, we have sent a link to reset the password." });
    render(<ForgotPassword />);
    fireEvent.change(screen.getByPlaceholderText("you@example.com"), { target: { value: "ada@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: /get link/i }));
    await screen.findByText(/we have sent a link/i);
    expect(fetchMock).toHaveBeenCalledWith("/api/forgot-password", expect.objectContaining({ method: "POST", body: JSON.stringify({ email: "ada@example.com" }) }));
  });

  it("shows the server's error, such as the rate limit", async () => {
    reply(false, { error: "Too many requests. Please try again later." });
    render(<ForgotPassword />);
    fireEvent.change(screen.getByPlaceholderText("you@example.com"), { target: { value: "ada@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: /get link/i }));
    await screen.findByText(/too many requests/i);
  });
});

describe("ResetPassword", () => {
  const fill = (a: string, b: string) => {
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: a } });
    fireEvent.change(screen.getByLabelText("Enter it again"), { target: { value: b } });
    fireEvent.click(screen.getByRole("button", { name: /change password/i }));
  };

  it("sends the token from the link together with the new password", async () => {
    resetApi(VALID, { ok: true, body: { message: "Your password has been changed. You can sign in now." } });
    render(<ResetPassword />);
    await screen.findByLabelText("New password");
    fill("N3w!Passw0rd#2026", "N3w!Passw0rd#2026");
    await screen.findByText(/password has been changed/i);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ token: "a".repeat(43), password: "N3w!Passw0rd#2026" });
    expect(screen.getByRole("link", { name: /sign in/i })).toHaveAttribute("href", "/accounts/login");
    expect(screen.queryByRole("link", { name: "Apply for verification" })).toBeNull();
  });

  it("offers an organization that just signed up the way to verification, through sign-in", async () => {
    mockQuery += "&welcome=1&for=organization";
    resetApi(VALID, { ok: true, body: { message: "Your password has been changed. You can sign in now." } });
    render(<ResetPassword />);
    await screen.findByLabelText("New password");
    fill("N3w!Passw0rd#2026", "N3w!Passw0rd#2026");
    expect(await screen.findByRole("link", { name: "Apply for verification" })).toHaveAttribute(
      "href",
      "/accounts/login?backto=%2Faccount%2Fverification"
    );
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/accounts/login");
  });

  it("does not call the server when the passwords differ or are weak", async () => {
    resetApi(VALID);
    render(<ResetPassword />);
    await screen.findByLabelText("New password");
    fill("N3w!Passw0rd#2026", "different");
    expect(await screen.findByText(/do not match/i)).toBeInTheDocument();
    fill("weak", "weak");
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/uppercase/i));
    expect(fetchMock).toHaveBeenCalledTimes(1); // only the link check
  });

  it("explains a link that went bad between the check and the submit", async () => {
    resetApi(VALID, { ok: false, body: { error: "This reset link is invalid or has expired. Request a new one." } });
    render(<ResetPassword />);
    await screen.findByLabelText("New password");
    fill("N3w!Passw0rd#2026", "N3w!Passw0rd#2026");
    await screen.findByText(/invalid or has expired/i);
  });

  it("checks the link on load and shows the form only for a live one", async () => {
    resetApi(VALID);
    render(<ResetPassword />);
    expect(screen.getByRole("status", { name: /checking your link/i })).toBeInTheDocument();
    expect(screen.queryByLabelText("New password")).toBeNull();
    await screen.findByLabelText("New password");
    expect(fetchMock).toHaveBeenCalledWith("/api/reset-password/check", expect.objectContaining({ method: "POST", body: JSON.stringify({ token: "a".repeat(43) }) }));
  });

  it("tells the person at once that an expired link is no good, and offers a new one", async () => {
    resetApi({ ok: true, body: { valid: false } });
    render(<ResetPassword />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/expired or was already used/i);
    expect(screen.getByRole("link", { name: /request a new link/i })).toHaveAttribute("href", "/accounts/forgot-password");
    expect(screen.queryByLabelText("New password")).toBeNull();
  });

  it("still shows the form when the check itself cannot be made", async () => {
    resetApi("offline");
    render(<ResetPassword />);
    await screen.findByLabelText("New password");
  });

  it("also shows the form when the check is rate limited", async () => {
    resetApi({ ok: false, body: { error: "Too many attempts. Please try again later." } });
    render(<ResetPassword />);
    await screen.findByLabelText("New password");
  });

  it("offers a new link when there is no token, and says what the welcome step is", () => {
    mockQuery = "welcome=1";
    render(<ResetPassword />);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: /request a new one/i })).toHaveAttribute("href", "/accounts/forgot-password");
  });
});
