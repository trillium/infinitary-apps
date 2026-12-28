import { DEFAULT_HATS } from "@shared/hats";
import * as m from "@shared/i18n/messages.generated";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runHatAction } from "./hatActions";
import type { PlacedHat } from "./hatAllocator";
import { applyHats, resetHats } from "./hatsState";

/** Intent: FORK-25's plan card: chuck and change write only in the message box (`data-composer-field`), and refuse in words elsewhere. */

class FakeField {
  value: string;
  attributes: Set<string>;
  selectionStart = 0;
  selectionEnd = 0;
  isConnected = true;
  // An edit asks the page for a frame to scroll its caret into view; none is drawn here.
  ownerDocument = { defaultView: { requestAnimationFrame: () => 0 } };
  disabled = false;
  readOnly = false;
  constructor(value: string, attributes: string[]) {
    this.value = value;
    this.attributes = new Set(attributes);
  }
  hasAttribute(name: string) {
    return this.attributes.has(name);
  }
  focus() {}
  dispatchEvent() {
    return true;
  }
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
    line: { field, inFrame: null, segments: [] },
  } as unknown as PlacedHat;
}

describe("hat actions that write", () => {
  beforeEach(() => {
    // The refusals below are those of the answer message-boxes; every-box, the default, is tested under the empty box.
    applyHats({ ...DEFAULT_HATS, hatWrites: "message-boxes" });
    vi.stubGlobal("HTMLTextAreaElement", FakeTextArea);
    vi.stubGlobal("HTMLInputElement", FakeInput);
    vi.stubGlobal("document", { execCommand: () => false });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    resetHats();
  });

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
    [
      "a read-only message box",
      () =>
        Object.assign(new FakeTextArea("alpha beta", ["data-composer-field"]), { readOnly: true }),
    ],
    [
      "a disabled message box",
      () =>
        Object.assign(new FakeTextArea("alpha beta", ["data-composer-field"]), { disabled: true }),
    ],
  ])("refuses in words on %s and leaves it as it was", (_name, make) => {
    const field = make();
    for (const action of ["chuck", "change"] as const) {
      const outcome = runHatAction(action, hatOver(field, "alpha"), null);
      expect(outcome).toHaveProperty("refused");
    }
    expect(field?.value ?? "alpha beta").toBe("alpha beta");
  });

  it("refuses in words when the word is no longer where its hat was drawn", () => {
    const box = new FakeTextArea("alpha beta", ["data-composer-field"]);
    const hat = hatOver(box, "beta");
    box.value = "alpha";
    expect(runHatAction("chuck", hat, null)).toHaveProperty("refused");
    expect(box.value).toBe("alpha");
  });

  it("brings a word into the message box that had focus, and refuses a box that cannot take it", () => {
    const target = new FakeTextArea("", ["data-composer-field"]);
    const source = hatOver(null, "word");
    expect(runHatAction("bring", source, target as unknown as HTMLTextAreaElement)).toEqual({
      done: true,
    });
    expect(target.value).toBe("word");
    target.readOnly = true;
    expect(runHatAction("bring", source, target as unknown as HTMLTextAreaElement)).toHaveProperty(
      "refused",
    );
    const other = new FakeInput("", []);
    expect(runHatAction("bring", source, other as unknown as HTMLInputElement)).toHaveProperty(
      "refused",
    );
  });
});

/** Intent: FORK-25's plan card: copy puts the word on the clipboard, and says so when the clipboard refuses it. */
describe("the copy hat action", () => {
  beforeEach(() => {
    vi.stubGlobal("HTMLTextAreaElement", FakeTextArea);
    vi.stubGlobal("HTMLInputElement", FakeInput);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("writes the hat's word to the clipboard and has no notice", async () => {
    const written: string[] = [];
    vi.stubGlobal("navigator", {
      clipboard: { writeText: async (text: string) => void written.push(text) },
    });
    const box = new FakeTextArea("alpha beta", ["data-composer-field"]);
    const outcome = runHatAction("copy", hatOver(box, "beta"), null);
    expect(outcome).toMatchObject({ done: true });
    if (!("later" in outcome)) throw new Error("copy gave no write to wait for");
    await expect(outcome.later).resolves.toBeNull();
    expect(written).toEqual(["beta"]);
  });

  it("gives the could-not-be-copied notice when the clipboard rejects the write", async () => {
    vi.stubGlobal("navigator", {
      clipboard: { writeText: async () => Promise.reject(new Error("denied")) },
    });
    const box = new FakeTextArea("alpha beta", ["data-composer-field"]);
    const outcome = runHatAction("copy", hatOver(box, "beta"), null);
    if (!("later" in outcome)) throw new Error("copy gave no write to wait for");
    await expect(outcome.later).resolves.toBe(m.hatsCopyFailed());
  });
});

/**
 * Intent (FORK-860, approved part empty-box-hats): in hat mode the default key
 * on an empty box's hat puts the cursor in the box, copy takes it and puts
 * nothing on the clipboard, and no hat writes into a secret box.
 */
describe("the hat of an empty box", () => {
  beforeEach(() => {
    vi.stubGlobal("HTMLTextAreaElement", FakeTextArea);
    vi.stubGlobal("HTMLInputElement", FakeInput);
    vi.stubGlobal("document", { execCommand: () => false });
    resetHats();
  });
  afterEach(() => vi.unstubAllGlobals());

  function emptyBoxHat(field: FakeField): PlacedHat {
    return {
      word: "",
      start: 0,
      end: 0,
      line: {
        field,
        inFrame: null,
        segments: [],
        empty: { kind: "hint", secret: false, width: 100, height: 16 },
      },
    } as unknown as PlacedHat;
  }

  it("takes the box, with its cursor at the empty spot, for take and for copy", () => {
    const written: string[] = [];
    vi.stubGlobal("navigator", {
      clipboard: { writeText: async (text: string) => void written.push(text) },
    });
    for (const action of ["take", "point", "follow", "copy"] as const) {
      const box = new FakeInput("", []);
      let focused = false;
      box.focus = () => {
        focused = true;
      };
      box.selectionStart = 5;
      expect(runHatAction(action, emptyBoxHat(box), null), action).toEqual({ done: true });
      expect(focused, action).toBe(true);
      expect(box.selectionStart, action).toBe(0);
    }
    expect(written).toEqual([]);
  });

  it("refuses bring, chuck and change in words, since the box has no words", () => {
    const box = new FakeTextArea("", ["data-composer-field"]);
    for (const action of ["chuck", "change"] as const)
      expect(runHatAction(action, emptyBoxHat(box), null)).toEqual({
        refused: m.hatsEmptyBoxNoWords(),
      });
    expect(runHatAction("bring", emptyBoxHat(box), null)).toEqual({
      refused: m.hatsEmptyBoxNoWords(),
    });
  });

  it("brings a word into a plain box only under every-box, and never into a secret one", () => {
    const source = hatOver(null, "word");
    const plain = new FakeInput("", []);
    applyHats({ ...DEFAULT_HATS, hatWrites: "message-boxes" });
    expect(runHatAction("bring", source, plain as unknown as HTMLInputElement)).toHaveProperty(
      "refused",
    );
    applyHats({ ...DEFAULT_HATS, hatWrites: "every-box" });
    expect(runHatAction("bring", source, plain as unknown as HTMLInputElement)).toEqual({
      done: true,
    });
    expect(plain.value).toBe("word");
    const secret = Object.assign(new FakeInput("", []), { type: "password" });
    expect(runHatAction("bring", source, secret as unknown as HTMLInputElement)).toHaveProperty(
      "refused",
    );
    expect(secret.value).toBe("");
  });
});
