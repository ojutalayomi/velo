import { planEmailMigration } from "../emailMigration";
import { normalizeEmail } from "../emailRules";

it("normalizes case and surrounding space only", () => {
  expect(normalizeEmail("  Ada.L+Tag@Example.COM ")).toBe("ada.l+tag@example.com");
});

describe("planEmailMigration", () => {
  it("rewrites mixed-case addresses and leaves normalized ones", () => {
    const plan = planEmailMigration([
      { _id: 1, email: "Ada@Example.com" },
      { _id: 2, email: "bob@example.com" },
    ]);
    expect(plan.rewrite).toEqual([{ _id: 1, from: "Ada@Example.com", to: "ada@example.com" }]);
    expect(plan.collisions).toEqual([]);
  });

  it("reports accounts that clash once case is ignored, and rewrites neither", () => {
    const plan = planEmailMigration([
      { _id: 1, email: "ada@example.com" },
      { _id: 2, email: "ADA@example.com" },
      { _id: 3, email: "cy@example.com" },
    ]);
    expect(plan.collisions).toEqual([{ email: "ada@example.com", ids: [1, 2] }]);
    expect(plan.rewrite).toEqual([]);
  });

  it("sets aside accounts with no address", () => {
    const plan = planEmailMigration([{ _id: 1 }, { _id: 2, email: "  " }, { _id: 3, email: 5 }]);
    expect(plan.missing).toEqual([1, 2, 3]);
  });
});
