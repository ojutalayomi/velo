import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import PostLimitsSetting from "../PostLimitsSetting";

jest.mock("@/lib/toast", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
const fetchMock = jest.fn();
beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({}) });
  global.fetch = fetchMock as never;
});

it("saves both numbers", async () => {
  render(<PostLimitsSetting initialLimits={{ standard: 1000, verified: 10000 }} />);
  const save = screen.getByRole("button", { name: "Save" });
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Everyone"), { target: { value: "1500" } });
  fireEvent.click(save);
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ postLimits: { standard: 1500, verified: 10000 } });
  await waitFor(() => expect(save).toBeDisabled());
});

it("explains a pair that can't be saved", () => {
  render(<PostLimitsSetting initialLimits={{ standard: 1000, verified: 10000 }} />);
  fireEvent.change(screen.getByLabelText("Verified accounts"), { target: { value: "900" } });
  expect(screen.getByRole("alert")).toHaveTextContent("can't be lower");
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
});
