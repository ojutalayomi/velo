import { parseTicket } from "../supportTicket";

describe("parseTicket", () => {
  it("accepts and trims a ticket", () => {
    expect(parseTicket({ subject: " Hi ", description: " Help ", priority: "high" })).toEqual({
      ok: true,
      ticket: { subject: "Hi", description: "Help", priority: "high" },
    });
  });
  it("falls back to medium for an unknown priority", () => {
    const r = parseTicket({ subject: "a", description: "b", priority: "x" });
    expect(r.ok && r.ticket.priority).toBe("medium");
  });
  it("rejects empty or oversized fields", () => {
    expect(parseTicket(null).ok).toBe(false);
    expect(parseTicket({ subject: "a", description: " " }).ok).toBe(false);
    expect(parseTicket({ subject: "a".repeat(121), description: "b" }).ok).toBe(false);
  });
});
