import { placeLabel } from "@/lib/placeLabel";

it("joins the area, the city and the country", () => {
  expect(placeLabel({ suburb: "Yaba", city: "Lagos", country: "Nigeria" })).toBe("Yaba, Lagos, Nigeria");
});
it("does not repeat a name that fills two slots", () => {
  expect(placeLabel({ city: "Lagos", country: "Nigeria" })).toBe("Lagos, Nigeria");
});
it("falls back to the first words of the full name", () => {
  expect(placeLabel({}, "Somewhere Park, Big Town, Region, Country")).toBe("Somewhere Park, Big Town");
});
it("is empty when there is nothing to go on", () => {
  expect(placeLabel(undefined)).toBe("");
});
