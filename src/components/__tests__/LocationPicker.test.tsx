import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { LocationPicker } from "@/components/LocationPicker";

jest.mock("usehooks-ts", () => ({ useMediaQuery: () => false }));

const fetchMock = jest.fn();
const onSelect = jest.fn();
const onOpenChange = jest.fn();
const PLACES = [
  { name: "Yaba, Lagos, Nigeria", lat: 6.51, lng: 3.371 },
  { name: "Yaba, Nigeria", lat: 6.5, lng: 3.4 },
];

beforeEach(() => {
  [fetchMock, onSelect, onOpenChange].forEach((m) => m.mockReset());
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ data: PLACES }) });
  global.fetch = fetchMock as never;
});

const open = () => render(<LocationPicker open onOpenChange={onOpenChange} onSelect={onSelect} />);
const type = (value: string) => fireEvent.change(screen.getByLabelText("Place name"), { target: { value } });

it("searches when asked and lists the matches", async () => {
  open();
  type("Yaba");
  expect(fetchMock).not.toHaveBeenCalled(); // not on every key
  fireEvent.click(screen.getByRole("button", { name: "Search places" }));
  expect(await screen.findByRole("button", { name: /Yaba, Lagos, Nigeria/ })).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith("/api/geocode/search?q=Yaba");
});

it("searches on Enter too", async () => {
  open();
  type("Yaba");
  fireEvent.keyDown(screen.getByLabelText("Place name"), { key: "Enter" });
  await screen.findByRole("list", { name: "Matching places" });
});

it("picking a match adds it with its coordinates and closes", async () => {
  open();
  type("Yaba");
  fireEvent.click(screen.getByRole("button", { name: "Search places" }));
  fireEvent.click(await screen.findByRole("button", { name: /Yaba, Lagos, Nigeria/ }));
  expect(onSelect).toHaveBeenCalledWith({ name: "Yaba, Lagos, Nigeria", lat: 6.51, lng: 3.371 });
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

it("says when nothing was found, and still lets the typed name be added", async () => {
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ data: [] }) });
  open();
  type("My cousin's place");
  fireEvent.click(screen.getByRole("button", { name: "Search places" }));
  expect(await screen.findByText(/No places found/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Add location" }));
  expect(onSelect).toHaveBeenCalledWith({ name: "My cousin's place" });
});

it("shows the server's reason when the search fails", async () => {
  fetchMock.mockResolvedValue({ ok: false, json: async () => ({ message: "Too many searches. Try again in a moment." }) });
  open();
  type("Yaba");
  fireEvent.click(screen.getByRole("button", { name: "Search places" }));
  expect(await screen.findByText("Too many searches. Try again in a moment.")).toBeInTheDocument();
});

it("does not search for one letter, and drops old matches when the text changes", async () => {
  open();
  type("Y");
  fireEvent.click(screen.getByRole("button", { name: "Search places" }));
  expect(await screen.findByText(/at least 2 letters/)).toBeInTheDocument();
  expect(fetchMock).not.toHaveBeenCalled();
  type("Yaba");
  fireEvent.click(screen.getByRole("button", { name: "Search places" }));
  await screen.findByRole("list", { name: "Matching places" });
  type("Yabaa");
  await waitFor(() => expect(screen.queryByRole("list", { name: "Matching places" })).toBeNull());
});
