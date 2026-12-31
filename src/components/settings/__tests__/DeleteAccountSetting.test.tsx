import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { DeleteAccountSetting } from "../DeleteAccountSetting";

jest.mock("@/lib/toast", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("usehooks-ts", () => ({ useMediaQuery: () => true }));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));

const base = { deleteAt: null, twoFactor: false, proof: "password", blocker: null };
const calls: [string, string, unknown][] = [];
let answers: Record<string, { ok: boolean; body: unknown }>;

beforeEach(() => {
  calls.length = 0;
  answers = {};
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method} ${url}`;
    calls.push([key, "", init?.body ? JSON.parse(String(init.body)) : undefined]);
    const { ok, body } = answers[key] ?? { ok: true, body: { data: {} } };
    return { ok, json: async () => body };
  }) as never;
});
const start = (status: object) => {
  answers["GET /api/account/delete"] = { ok: true, body: { data: { ...base, ...status } } };
  render(<DeleteAccountSetting />);
};

it("asks for the password, shows a refusal, then the date and a way back", async () => {
  start({});
  fireEvent.click(await screen.findByRole("button", { name: /delete account/i }));
  const confirm = await screen.findByRole("button", { name: "Delete my account" });
  expect(confirm).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "pw" } });

  answers["POST /api/account/delete"] = { ok: false, body: { message: "That password isn't right." } };
  fireEvent.click(confirm);
  expect(await screen.findByRole("alert")).toHaveTextContent("That password isn't right.");

  answers["POST /api/account/delete"] = { ok: true, body: { data: { deleteAt: "2027-01-14T10:00:00Z" } } };
  fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
  const keep = await screen.findByRole("button", { name: "Keep my account", hidden: true });
  expect(calls.at(-1)?.[2]).toEqual({ password: "pw" });

  answers["DELETE /api/account/delete"] = { ok: true, body: { data: { deleteAt: null } } };
  fireEvent.click(keep);
  await waitFor(() => expect(screen.queryByText(/will be deleted on/)).toBeNull());
});

it("emails a code to someone who signs in with Google", async () => {
  start({ proof: "code", twoFactor: true });
  fireEvent.click(await screen.findByRole("button", { name: /delete account/i }));
  fireEvent.click(await screen.findByRole("button", { name: "Email me a code" }));
  fireEvent.change(await screen.findByLabelText("Code we emailed you"), { target: { value: "123456" } });
  fireEvent.change(screen.getByLabelText("Authentication code"), { target: { value: "654321" } });
  fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
  await waitFor(() => expect(calls.at(-1)?.[2]).toEqual({ emailCode: "123456", code: "654321" }));
});

it("tells an admin why not", async () => {
  start({ blocker: "Admin accounts can't be deleted here." });
  expect(await screen.findByText("Admin accounts can't be deleted here.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /delete account/i })).toBeNull();
});
