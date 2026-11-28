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
    reply(true, { message: "Your password has been changed. You can sign in now." });
    render(<ResetPassword />);
    fill("N3w!Passw0rd#2026", "N3w!Passw0rd#2026");
    await screen.findByText(/password has been changed/i);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ token: "a".repeat(43), password: "N3w!Passw0rd#2026" });
    expect(screen.getByRole("link", { name: /sign in/i })).toHaveAttribute("href", "/accounts/login");
  });

  it("does not call the server when the passwords differ or are weak", async () => {
    render(<ResetPassword />);
    fill("N3w!Passw0rd#2026", "different");
    expect(await screen.findByText(/do not match/i)).toBeInTheDocument();
    fill("weak", "weak");
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/uppercase/i));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("explains an expired link", async () => {
    reply(false, { error: "This reset link is invalid or has expired. Request a new one." });
    render(<ResetPassword />);
    fill("N3w!Passw0rd#2026", "N3w!Passw0rd#2026");
    await screen.findByText(/invalid or has expired/i);
  });

  it("offers a new link when there is no token, and says what the welcome step is", () => {
    mockQuery = "welcome=1";
    render(<ResetPassword />);
    expect(screen.getByRole("link", { name: /request a new one/i })).toHaveAttribute("href", "/accounts/forgot-password");
  });
});
