import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import AffiliationPage from "../page";

jest.mock("@/lib/toast", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));

const person = (_id: string, name: string) => ({ _id, name, username: name.toLowerCase(), displayPicture: "", verified: false });
const serve = (data: object) => {
  const mock = jest.fn(async (..._args: unknown[]) => ({ ok: true, json: async () => ({ data }) }));
  global.fetch = mock as never;
  return () => mock.mock.calls.slice(1).map(([, init]) => [(init as RequestInit).method, JSON.parse(String((init as RequestInit).body))]);
};

it("lets an organization invite, and asks before removing someone", async () => {
  const sent = serve({ organization: true, people: [{ ...person("u1", "Ada"), status: "active" }], invitations: [], belongsTo: null });
  render(<AffiliationPage />);
  fireEvent.change(await screen.findByLabelText("Username to invite"), { target: { value: "@obi" } });
  fireEvent.click(screen.getByText("Invite"));
  await waitFor(() => expect(sent()).toEqual([["POST", { username: "@obi" }]]));
  await waitFor(() => expect((screen.getByText("Remove") as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByText("Remove"));
  await screen.findByText("Remove @ada?");
  expect(sent()).toHaveLength(1);
  fireEvent.click(screen.getAllByText("Remove").at(-1)!);
  await waitFor(() => expect(sent()[1]).toEqual(["DELETE", { userId: "u1" }]));
});

it("lets a person answer an invitation, and has no invite form for them", async () => {
  const sent = serve({ organization: false, people: [], invitations: [person("o1", "Ministry")], belongsTo: null });
  render(<AffiliationPage />);
  fireEvent.click(await screen.findByText("Accept"));
  await waitFor(() => expect(sent()).toEqual([["PATCH", { orgId: "o1", accept: true }]]));
  expect(screen.queryByLabelText("Username to invite")).toBeNull();
});
