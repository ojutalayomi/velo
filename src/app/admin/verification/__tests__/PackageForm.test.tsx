import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import PackageForm from "../PackageForm";

jest.mock("@/lib/toast", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

it("saves the badge that was picked: a shape and a colour", async () => {
  const fetchMock = jest.fn(async (..._args: unknown[]) => ({ ok: true, json: async () => ({}) }));
  global.fetch = fetchMock as never;
  const onSaved = jest.fn();
  render(<PackageForm initial={null} onSaved={onSaved} onCancel={() => {}} />);
  expect(screen.getByRole("radio", { name: "Tick" }).getAttribute("aria-checked")).toBe("true");
  fireEvent.click(screen.getByRole("radio", { name: "Square" }));
  fireEvent.click(screen.getByRole("radio", { name: "Gold" }));
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Organization" } });
  fireEvent.change(screen.getByLabelText(/Price in naira/), { target: { value: "75000" } });
  fireEvent.click(screen.getByText("Save"));
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  const body = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
  expect(body.package).toMatchObject({ badge: "square:gold", price: 7500000 });
});
