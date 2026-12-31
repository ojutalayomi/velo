import { fireEvent, render, screen } from "@testing-library/react";

import { AffiliateList } from "@/components/AffiliateList";

const person = (n: number) => ({ _id: `p${n}`, name: `Person ${n}`, username: `user${n}`, displayPicture: "", verified: false });
const reply = (people: object[]) => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ data: people }) })) as never;
};

it("finds a person by username, and says when nobody matches", async () => {
  reply([1, 2, 3, 4, 5, 6].map(person));
  render(<AffiliateList username="oyagist" name="OyaGist" />);
  const search = await screen.findByLabelText("Search affiliates");
  fireEvent.change(search, { target: { value: "@USER4" } });
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  fireEvent.change(search, { target: { value: "impostor" } });
  expect(screen.getByText('No affiliate matches "impostor".')).toBeInTheDocument();
});

it("shows an empty list as an answer, without a search box", async () => {
  reply([]);
  render(<AffiliateList username="oyagist" name="OyaGist" />);
  expect(await screen.findByText("No one is listed yet.")).toBeInTheDocument();
  expect(screen.queryByLabelText("Search affiliates")).toBeNull();
});
