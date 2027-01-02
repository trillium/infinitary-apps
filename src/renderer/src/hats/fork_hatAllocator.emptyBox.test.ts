import { DEFAULT_HATS } from "@shared/hats";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TokenHat } from "../cursorless/lib-common/index";
import { allocateOver, forgetHats } from "./hatAllocator";
import type { HatLine } from "./hatTargets";

class FakeBox {
  value = "";
  isConnected = true;
  autocomplete = "";
  type = "text";
  getClientRects = () => [{}];
  getAttribute = () => null;
}

const box = new FakeBox();

function page(text: string, top: number): HatLine {
  return {
    text,
    owner: page,
    ownerText: text,
    ownerBase: 0,
    segments: [],
    field: null,
    inFrame: null,
    fontPx: 16,
    shown: { from: 0, to: text.length },
    top,
    left: 0,
  };
}

/** The hint line a scan reads over an empty message box: the box's own, and not a word of the page. */
function hint(text: string, top: number): HatLine {
  return {
    ...page(text, top),
    owner: box as unknown as object,
    ownerText: "",
    field: box as unknown as HatLine["field"],
    empty: { kind: "hint", secret: false, width: 100, height: 16 },
  };
}

/**
 * Intent: the window's other words keep the hats they wore before command
 * search covered them, an empty message box's hint included (FORK-2056
 * review finding covered-empty-box-loses-hat). While a layer covers the box, a
 * round scans none of its lines, yet the page still lists the box as rendered.
 */
describe("the hat of an empty box a layer covers for a moment", () => {
  beforeEach(() => {
    vi.stubGlobal("HTMLInputElement", FakeBox);
    vi.stubGlobal("HTMLTextAreaElement", FakeBox);
    vi.stubGlobal("HTMLIFrameElement", class {});
    vi.stubGlobal("window", { getSelection: () => null });
    vi.stubGlobal("document", {
      querySelectorAll: () => [box],
      activeElement: null,
    });
    forgetHats();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("gives the hint back the hat it wore when the layer closes, not the one a fresh allocation would", () => {
    const open = () => [page("aa", 0), page("aa", 20), hint("aa", 40), page("aa", 60)];
    // Words rank by their place down the column from the line nearest the cursor, so the cursor decides the hint's hat.
    const hintHat = (hats: readonly TokenHat[]) =>
      hats.filter((hat) => hat.token.text === "").map((hat) => hat.hatStyle);
    // Nearest the first line, the hint ranks third of four words.
    const before = hintHat(allocateOver(open(), DEFAULT_HATS, { x: 0, y: 0 }));
    expect(before).toEqual(["green"]);
    // The layer's own words are all a scan reads while it covers the window.
    allocateOver([page("q", 0)], DEFAULT_HATS, { x: 0, y: 0 });
    // Closed, with the cursor at the last line, a fresh allocation would rank the hint second and give it blue.
    expect(hintHat(allocateOver(open(), DEFAULT_HATS, { x: 0, y: 60 }))).toEqual(before);
  });
});
