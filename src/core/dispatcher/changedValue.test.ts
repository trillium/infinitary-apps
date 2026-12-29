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
      before: [{ id: "mini", name: "Mac mini", work: true }],
      after: [{ id: "mini", name: "Mac mini", work: false }],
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
        before: [{ id: "mini", name: "Mac mini", work: true }],
        after: [{ id: "mini", name: "Mac mini", work: false }],
        canUndo: true,
      }),
    ).toBe(
      "On your words (“turn off Can take work”, from the window): Mac mini work off. Was Mac mini can take work: on, now Mac mini can take work: off. Say undo that to put it back",
    );
  });

  it("shows a paired computer by its name, never its id", () => {
    const id = "3f2b8c1e-7d44-4a0e-9b53-1c2d3e4f5a6b";
    const moved = changedPart(
      { devices: [{ id, name: "Studio", work: true }] },
      { devices: [{ id, name: "Studio", work: false }] },
    );
    const line = onWordsLine({
      words: "stop work on Studio",
      screen: "the window",
      done: "done",
      ...moved,
    });
    expect(line).toContain("Was Studio can take work: on, now Studio can take work: off");
    expect(line).not.toContain(id);
    expect(line).not.toContain("devices:");
  });

  it("says an integration rule by the words Settings shows", () => {
    const moved = changedPart(
      { integrations: [{ id: "github", rules: [{ name: "create_issue", rule: "ask" }] }] },
      { integrations: [{ id: "github", rules: [{ name: "create_issue", rule: "allow" }] }] },
    );
    const line = onWordsLine({
      words: "always allow",
      screen: "the window",
      done: "done",
      ...moved,
    });
    expect(line).toContain(
      "Was github create_issue Asks you, now github create_issue Always allowed",
    );
    expect(line).not.toContain("rules:");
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
