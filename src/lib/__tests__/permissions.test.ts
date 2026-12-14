import { combineMediaStates, PermissionStates, shouldAskPermissions } from "../permissions";

const states = (over: Partial<PermissionStates> = {}): PermissionStates => ({
  notifications: "prompt",
  media: "prompt",
  location: "prompt",
  ...over,
});

describe("shouldAskPermissions", () => {
  it("asks a person who hasn't been asked and has something left", () => {
    expect(shouldAskPermissions(states(), false)).toBe(true);
  });
  it("doesn't ask twice", () => {
    expect(shouldAskPermissions(states(), true)).toBe(false);
  });
  it("doesn't ask when everything is decided or unsupported", () => {
    expect(
      shouldAskPermissions(states({ notifications: "granted", media: "denied", location: "unsupported" }), false)
    ).toBe(false);
  });
  it("asks when just one is undecided", () => {
    expect(shouldAskPermissions(states({ notifications: "granted", media: "granted" }), false)).toBe(true);
  });
});

describe("combineMediaStates", () => {
  it("is blocked if either is blocked", () => {
    expect(combineMediaStates("granted", "denied")).toBe("denied");
  });
  it("is allowed only when both are", () => {
    expect(combineMediaStates("granted", "granted")).toBe("granted");
    expect(combineMediaStates("granted", "prompt")).toBe("prompt");
  });
  it("is unsupported only when both are", () => {
    expect(combineMediaStates("unsupported", "unsupported")).toBe("unsupported");
    expect(combineMediaStates("unsupported", "prompt")).toBe("prompt");
  });
});
