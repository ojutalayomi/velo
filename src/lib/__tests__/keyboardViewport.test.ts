import { deleteLastCharacter } from "../graphemes";
import { keyboardInset } from "../keyboardViewport";

describe("keyboardInset", () => {
  it("is what the keyboard covers", () => {
    expect(keyboardInset(800, { height: 460, scale: 1 })).toBe(340);
  });
  it("ignores browser bars and pinch zoom", () => {
    expect(keyboardInset(800, { height: 744, scale: 1 })).toBe(0);
    expect(keyboardInset(800, { height: 400, scale: 2 })).toBe(0);
  });
});

describe("deleteLastCharacter", () => {
  it("removes a whole emoji, however it is built", () => {
    expect(deleteLastCharacter("hi 👨‍👩‍👧")).toBe("hi ");
    expect(deleteLastCharacter("👍🏽")).toBe("");
    expect(deleteLastCharacter("abc")).toBe("ab");
    expect(deleteLastCharacter("")).toBe("");
  });
});
