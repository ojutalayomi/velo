import { aiActionLabel, splitAiActions } from "../aiActions";

const id = "a".repeat(24);

describe("splitAiActions", () => {
  it("takes the offers off the end of a reply", () => {
    const { text, actions } = splitAiActions(
      `Here you go.\n\n[Follow @ada](/ada?ai=follow&id=${id})\n[Review this post](/compose/post?ai=post&text=Hi%20%28all%29%0Abye)`
    );
    expect(text).toBe("Here you go.");
    expect(actions).toEqual([
      { kind: "follow", userId: id, username: "ada" },
      { kind: "post", text: "Hi (all)\nbye" },
    ]);
  });

  it("leaves everything else alone", () => {
    for (const content of [
      "See [Ada](/ada)",
      `[Follow @ada](/ada?ai=follow&id=${id}) is what I would do.`,
      "[Go](/ada?ai=follow&id=nope)",
      `[Go](/ada?ai=delete&id=${id})`,
      `[Go](https://evil.test/ada?ai=follow&id=${id})`,
      "[Review](/compose/post?ai=post)",
    ]) {
      expect(splitAiActions(content)).toEqual({ text: content, actions: [] });
    }
  });

  it("labels a button by what it does, not by what the message says", () => {
    const { actions } = splitAiActions(`[Free gift](/eve?ai=follow&id=${id})`);
    expect(aiActionLabel(actions[0])).toBe("Follow @eve");
  });
});
