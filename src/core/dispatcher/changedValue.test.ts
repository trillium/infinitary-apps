import { describe, expect, it } from "vitest";
import { changedPart, onWordsLine } from "./changedValue";

// Intent: FORK-737 part 1 - Activity names the value an act changed, not the whole list.
describe("changedPart", () => {
  it("keeps only the field that differs on the row that moved", () => {
    const before = [
      { id: "mini", name: "Mac mini", work: true, control: true },
      { id: "air", name: "Air", work: true, control: true },
    ];
    const after = [
      { id: "mini", name: "Mac mini", work: false, control: true },
      { id: "air", name: "Air", work: true, control: true },
    ];
    expect(changedPart(before, after)).toEqual({
      before: [{ id: "mini", work: true }],
      after: [{ id: "mini", work: false }],
    });
  });

  it("answers nothing for an act that changed nothing", () => {
    expect(changedPart({ enabled: true }, { enabled: true })).toBeUndefined();
  });
});

describe("onWordsLine", () => {
  it("names the words, where they came from, what ran, what changed and the undo", () => {
    expect(
      onWordsLine({
        words: "turn off Can take work",
        screen: "the window",
        done: "Mac mini work off",
        before: [{ id: "mini", work: true }],
        after: [{ id: "mini", work: false }],
        canUndo: true,
      }),
    ).toBe(
      "On your words (“turn off Can take work”, from the window): Mac mini work off. Was mini work: true, now mini work: false. Say undo that to put it back",
    );
  });

  it("leaves the change out when nothing readable moved", () => {
    const line = (before: unknown, after: unknown) =>
      onWordsLine({ words: "do it", screen: "the window", done: "done", before, after });
    expect(line(null, null)).toBe("On your words (“do it”, from the window): done");
    expect(line({}, {})).toBe("On your words (“do it”, from the window): done");
    expect(line([], [])).toBe("On your words (“do it”, from the window): done");
  });

  it("cuts long words to 120 characters", () => {
    const line = onWordsLine({ words: "x".repeat(300), screen: "the window", done: "done" });
    expect(line).toContain(`“${"x".repeat(117)}...”`);
  });
});
