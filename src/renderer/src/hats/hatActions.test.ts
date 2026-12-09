import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runHatAction } from "./hatActions";
import type { PlacedHat } from "./hatAllocator";

/** Intent: FORK-25's plan card: chuck and change write only in the message box (`data-composer-field`), and refuse in words elsewhere. */

class FakeField {
  value: string;
  attributes: Set<string>;
  selectionStart = 0;
  selectionEnd = 0;
  constructor(value: string, attributes: string[]) {
    this.value = value;
    this.attributes = new Set(attributes);
  }
  hasAttribute(name: string) {
    return this.attributes.has(name);
  }
  focus() {}
  setSelectionRange(from: number, to: number) {
    this.selectionStart = from;
    this.selectionEnd = to;
  }
  setRangeText(text: string) {
    this.value =
      this.value.slice(0, this.selectionStart) + text + this.value.slice(this.selectionEnd);
  }
}

class FakeTextArea extends FakeField {}
class FakeInput extends FakeField {}

function hatOver(field: FakeField | null, word: string): PlacedHat {
  const start = field?.value.indexOf(word) ?? 0;
  return {
    word,
    start,
    end: start + word.length,
    line: { field, element: {}, node: {} },
  } as unknown as PlacedHat;
}

describe("hat actions that write", () => {
  beforeEach(() => {
    vi.stubGlobal("HTMLTextAreaElement", FakeTextArea);
    vi.stubGlobal("HTMLInputElement", FakeInput);
    vi.stubGlobal("document", { execCommand: () => false });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("chucks a word and its space in the message box", () => {
    const box = new FakeTextArea("alpha beta", ["data-composer-field"]);
    expect(runHatAction("chuck", hatOver(box, "alpha"), null)).toEqual({ done: true });
    expect(box.value).toBe("beta");
  });

  it("changes a word in the message box, leaving the space", () => {
    const box = new FakeTextArea("alpha beta", ["data-composer-field"]);
    expect(runHatAction("change", hatOver(box, "alpha"), null)).toEqual({ done: true });
    expect(box.value).toBe(" beta");
  });

  it.each([
    ["a text area that is not a message box", () => new FakeTextArea("alpha beta", [])],
    ["a one-line input", () => new FakeInput("alpha beta", ["data-composer-field"])],
    ["read-only text", () => null],
  ])("refuses in words on %s and leaves it as it was", (_name, make) => {
    const field = make();
    const outcome = runHatAction("chuck", hatOver(field, "alpha"), null);
    expect(outcome).toHaveProperty("refused");
    expect(field?.value ?? "alpha beta").toBe("alpha beta");
  });
});
