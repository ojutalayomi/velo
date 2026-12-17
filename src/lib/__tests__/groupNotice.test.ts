import { joinNames, memberLeftText, memberRemovedText } from "../groupNotice";

describe("group notices", () => {
  it("joins names as a sentence", () => {
    expect(joinNames(["A"])).toBe("A");
    expect(joinNames(["A", "B"])).toBe("A and B");
    expect(joinNames(["A", "B", "C"])).toBe("A, B and C");
  });
  it("says who removed whom", () => {
    expect(memberRemovedText("Ada", ["Bo"])).toBe("Ada removed Bo");
    expect(memberRemovedText(undefined, [])).toBe("An admin removed a member");
  });
  it("says who left", () => {
    expect(memberLeftText("Bo")).toBe("Bo left");
    expect(memberLeftText(undefined)).toBe("Someone left");
  });
});
