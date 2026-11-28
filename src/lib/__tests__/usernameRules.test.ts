import { isReservedUsername, usernameError } from "@/lib/usernameRules";

it("accepts 3-20 letters, digits and underscores", () => {
  for (const ok of ["abc", "Ada_99", "a".repeat(20), "_x_"]) expect(usernameError(ok)).toBeNull();
});

it("refuses anything else", () => {
  for (const bad of ["ab", "a".repeat(21), "has space", "dash-ed", "dot.ted", "émile", "", "😀😀😀", { $ne: 1 }, null, 5]) {
    expect(usernameError(bad)).not.toBeNull();
  }
});

it("reserves top-level routes in any letter case", () => {
  for (const name of ["status", "Status", "ADMIN", "api", "accounts", "home", "login", "velo"]) {
    expect(isReservedUsername(name)).toBe(true);
    expect(usernameError(name)).toBe("That username is not available");
  }
  expect(isReservedUsername("ada")).toBe(false);
});
