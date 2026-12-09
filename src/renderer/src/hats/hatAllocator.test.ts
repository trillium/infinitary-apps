import { DEFAULT_HATS, hatStyleMap } from "@shared/hats";
import { describe, expect, it } from "vitest";
import { HatStability, Position, Range, type TextEditor } from "./engine/common";
import { allocateHats } from "./engine/engine/allocateHats";
import { TokenGraphemeSplitter } from "./engine/engine/tokenGraphemeSplitter/tokenGraphemeSplitter";

function editorOf(lines: string[]): TextEditor {
  const starts: number[] = [];
  let length = 0;
  for (const line of lines) {
    starts.push(length);
    length += line.length + 1;
  }
  const text = lines.join("\n");
  const offsetAt = (position: Position) => (starts[position.line] ?? 0) + position.character;
  return {
    id: "test",
    document: {
      languageId: "plaintext",
      getText: (range) => (range ? text.slice(offsetAt(range.start), offsetAt(range.end)) : text),
      offsetAt,
      positionAt: (offset) => {
        const line = starts.filter((start) => start <= offset).length - 1;
        return new Position(line, offset - (starts[line] ?? 0));
      },
    },
    visibleRanges: lines.map(
      (line, at) => new Range(new Position(at, 0), new Position(at, line.length)),
    ),
    selections: [{ active: new Position(0, 0) }],
  };
}

function allocate(lines: string[], settings = DEFAULT_HATS) {
  const editor = editorOf(lines);
  return allocateHats({
    ide: { configuration: { getOwnConfiguration: () => ["_"] } },
    tokenGraphemeSplitter: new TokenGraphemeSplitter(),
    enabledHatStyles: hatStyleMap(settings),
    forceTokenHats: undefined,
    oldTokenHats: [],
    hatStability: HatStability.balanced,
    activeTextEditor: editor,
    visibleTextEditors: [editor],
  }).map((hat) => `${hat.token.text}: ${hat.hatStyle} ${hat.grapheme}`);
}

/** Intent: hats match what a person sees in VS Code (FORK-25 plan card; FORK-70 review): the engine's allocator gives the word nearest the cursor the grey default hat. */
describe("the vendored Cursorless allocator", () => {
  it("gives the grey hat to the word nearest the cursor, over a letter after its first, as Cursorless does", () => {
    expect(allocate(["bat bar"])).toEqual(["bat: default a", "bar: default r"]);
  });

  it("moves to a coloured hat once the grey one over a letter is taken", () => {
    expect(allocate(["aa aa"])).toEqual(["aa: default a", "aa: blue a"]);
  });

  it("gives plain colours before shaped ones when shapes are on", () => {
    const hats = allocate(
      Array.from({ length: 8 }, () => "a"),
      {
        ...DEFAULT_HATS,
        shapes: { ...DEFAULT_HATS.shapes, fox: true },
      },
    );
    expect(hats.slice(0, 6).map((hat) => hat.split(": ")[1])).toEqual([
      "default a",
      "blue a",
      "green a",
      "red a",
      "pink a",
      "yellow a",
    ]);
    expect(hats[6]).toBe("a: default-fox a");
  });
});
