import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import EmailChangeToggle from "../EmailChangeToggle";

jest.mock("@/lib/toast", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
const fetchMock = jest.fn();
beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({}) });
  global.fetch = fetchMock as never;
});

it("turns email changes off and then on, sending only that switch", async () => {
  render(<EmailChangeToggle initialAllowed />);
  expect(screen.getByText("Email changes are allowed")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
  await screen.findByText("Email changes are turned off");
  expect(fetchMock).toHaveBeenCalledWith("/api/admin/site", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ allowEmailChange: false }) }));
  fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
  await waitFor(() => expect(screen.getByText("Email changes are allowed")).toBeInTheDocument());
});

it("stays as it was when the server refuses", async () => {
  fetchMock.mockResolvedValue({ ok: false, json: async () => ({ message: "No" }) });
  render(<EmailChangeToggle initialAllowed />);
  fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(screen.getByText("Email changes are allowed")).toBeInTheDocument();
});
