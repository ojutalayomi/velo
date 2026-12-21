import { cronAuthorized } from "@/lib/cronAuth";

const SECRET = "s".repeat(32);

it("lets in the exact bearer secret", () => {
  expect(cronAuthorized(`Bearer ${SECRET}`, SECRET)).toBe(true);
});
it.each([null, "", SECRET, `Bearer ${"x".repeat(32)}`, `bearer ${SECRET}`, `Bearer ${SECRET} `])("refuses %p", (header) => {
  expect(cronAuthorized(header, SECRET)).toBe(false);
});
it("lets nobody in when no secret is set, or a weak one", () => {
  expect(cronAuthorized("Bearer ", "")).toBe(false);
  expect(cronAuthorized("Bearer undefined", undefined)).toBe(false);
  expect(cronAuthorized("Bearer short", "short")).toBe(false);
});
