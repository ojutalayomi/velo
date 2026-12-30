import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import VerificationAdmin from "../VerificationAdmin";

jest.mock("@/lib/toast", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

const listing = {
  data: [], total: 0, pageSize: 20, packages: [], refunds: [], paymentsAvailable: true,
  renamed: [{
    userId: "u1", name: "Elon Musk", username: "ada", displayPicture: "", at: new Date().toISOString(),
    approved: { name: "Ada Obi", username: "ada" }, appliedAs: "Ada Obi",
  }],
};

it("shows a new name beside the approved one, and sends back the name that was on the screen", async () => {
  const fetchMock = jest.fn<Promise<unknown>, unknown[]>(async () => ({ ok: true, json: async () => listing }));
  global.fetch = fetchMock as never;
  render(<VerificationAdmin />);
  expect(await screen.findByText("Elon Musk")).toBeTruthy();
  expect(screen.getByText("Ada Obi (@ada)")).toBeTruthy();
  expect(screen.queryByText("No one is waiting for a decision.")).toBeNull();
  fireEvent.click(screen.getByText("Approve"));
  await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit)?.method === "PATCH")).toBe(true));
  const patch = fetchMock.mock.calls.find(([, init]) => (init as RequestInit)?.method === "PATCH")!;
  expect(JSON.parse(String((patch[1] as RequestInit).body))).toEqual({
    nameOf: "u1", seen: { name: "Elon Musk", username: "ada" }, approve: true, note: "",
  });
});
