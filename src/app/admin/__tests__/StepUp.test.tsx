import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import StepUp from "../StepUp";

const refresh = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
jest.mock("@/lib/toast", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("@simplewebauthn/browser", () => ({ startAuthentication: jest.fn() }));

const fetchMock = jest.fn();
beforeEach(() => {
  refresh.mockReset();
  fetchMock.mockReset();
  global.fetch = fetchMock as never;
});

describe("admin step-up", () => {
  it("offers only the passkey when the admin has no two-factor", () => {
    render(<StepUp />);
    expect(screen.getByRole("button", { name: "Verify with passkey" })).toBeTruthy();
    expect(screen.queryByText("Use an authentication code instead")).toBeNull();
  });

  it("offers a code as the other way in when two-factor is on, and can go back", () => {
    render(<StepUp otpAvailable />);
    fireEvent.click(screen.getByText("Use an authentication code instead"));
    expect(screen.getByLabelText("Authentication code")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Verify with passkey" })).toBeNull();
    fireEvent.click(screen.getByText("Use a passkey instead"));
    expect(screen.getByRole("button", { name: "Verify with passkey" })).toBeTruthy();
  });

  it("sends the code and opens the admin area on success", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ verified: true }) });
    render(<StepUp otpAvailable />);
    fireEvent.click(screen.getByText("Use an authentication code instead"));
    fireEvent.change(screen.getByLabelText("Authentication code"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify code" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/stepup/otp",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ code: "123456" }) })
    );
  });

  it("shows why a code was refused and stays on the form", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ message: "That code isn't right." }) });
    render(<StepUp otpAvailable />);
    fireEvent.click(screen.getByText("Use an authentication code instead"));
    fireEvent.change(screen.getByLabelText("Authentication code"), { target: { value: "000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify code" }));
    expect((await screen.findByRole("alert")).textContent).toBe("That code isn't right.");
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Authentication code")).toBeTruthy();
  });

  it("does not send an empty code", () => {
    render(<StepUp otpAvailable />);
    fireEvent.click(screen.getByText("Use an authentication code instead"));
    expect((screen.getByRole("button", { name: "Verify code" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
