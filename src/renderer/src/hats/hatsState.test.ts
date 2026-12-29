import { DEFAULT_HATS } from "@shared/hats";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { markWebViewPage } from "../webView/webViewPage";
import {
  applyHats,
  applyTypeAtCursor,
  hatsActive,
  hatsView,
  rereadHats,
  resetHats,
  startTaking,
  toggleHats,
} from "./hatsState";

/** Intent: The captain's standing direction for the fork (d:d-3c69tv): the switch starts on and a person can turn it off; FORK-25's plan card: hiding hats leaves Cursorless on, as VS Code's toggleDecorations does. */
const recording: boolean[] = [];

describe("the hats state", () => {
  beforeEach(() => {
    const root = new Set<string>();
    vi.stubGlobal("document", {
      activeElement: null,
      documentElement: {
        hasAttribute: (name: string) => root.has(name),
        setAttribute: (name: string) => root.add(name),
      },
    });
    vi.stubGlobal("HTMLTextAreaElement", class {});
    vi.stubGlobal("HTMLInputElement", class {});
    recording.length = 0;
    vi.stubGlobal("window", {
      infinitary: {
        keyboard: { record: async (on: boolean) => void recording.push(on) },
        settings: { onHats: () => () => {}, getHats: () => new Promise(() => {}) },
      },
    });
    resetHats();
  });

  afterEach(() => vi.unstubAllGlobals());

  it("draws hats from the start, as the switch ships on", () => {
    applyHats(DEFAULT_HATS);
    expect(hatsActive(hatsView())).toBe(true);
  });

  // FORK-860 part 1: the switch is saved apart from the row, so a pushed row must not forget it.
  it("keeps the saved type-at-cursor switch when the hats row is pushed again", () => {
    expect(hatsView().typeAtCursor).toBeNull();
    applyTypeAtCursor(false);
    applyHats(DEFAULT_HATS);
    expect(hatsView().typeAtCursor).toBe(false);
  });

  it("counts a row not yet read as off: no hats and no toggle until the saved row arrives", () => {
    expect(hatsActive(hatsView())).toBe(false);
    toggleHats(true);
    expect(hatsView().showing).toBe(false);
    startTaking();
    expect(hatsView().taking).toBeNull();
  });

  it("reads the row again when the first mate's answer arrives after a refused read", async () => {
    let reads = 0;
    vi.stubGlobal("window", {
      infinitary: {
        keyboard: { record: async () => {} },
        settings: {
          onHats: () => () => {},
          getHats: () =>
            ++reads === 1
              ? Promise.reject(new Error("Update Infinitary there."))
              : Promise.resolve(DEFAULT_HATS),
        },
      },
    });
    resetHats();
    hatsView();
    await vi.waitFor(() => expect(hatsView().refused).not.toBeNull());
    rereadHats();
    await vi.waitFor(() => expect(hatsView().read).toBe(true));
    expect(hatsView().refused).toBeNull();
    expect(hatsActive(hatsView())).toBe(true);
  });

  it("keeps the words of a refused read until a row arrives, and draws nothing meanwhile", async () => {
    const words = "Update Infinitary on the Mac mini to read its hats.";
    vi.stubGlobal("window", {
      infinitary: {
        keyboard: { record: async () => {} },
        settings: { onHats: () => () => {}, getHats: () => Promise.reject(new Error(words)) },
      },
    });
    resetHats();
    expect(hatsView().refused).toBeNull();
    await vi.waitFor(() => expect(hatsView().refused).toBe(words));
    expect(hatsActive(hatsView())).toBe(false);
    applyHats(DEFAULT_HATS);
    expect(hatsView().refused).toBeNull();
  });

  it("draws nothing while Cursorless is off, whatever the toggle says", () => {
    applyHats({ ...DEFAULT_HATS, enabled: false });
    toggleHats(true);
    expect(hatsActive(hatsView())).toBe(false);
  });

  it("draws nothing and starts no hat mode in a browser's web-view page, where no hat key is heard", () => {
    markWebViewPage();
    applyHats({ ...DEFAULT_HATS, enabled: true });
    expect(hatsActive(hatsView())).toBe(false);
    startTaking();
    expect(hatsView().taking).toBeNull();
  });

  it("shows hats as soon as Cursorless turns on when show at start is on", () => {
    applyHats({ ...DEFAULT_HATS, enabled: true });
    expect(hatsActive(hatsView())).toBe(true);
  });

  it("starts hidden when show at start is off, and the toggle then shows them", () => {
    applyHats({ ...DEFAULT_HATS, enabled: true, showOnStart: false });
    expect(hatsActive(hatsView())).toBe(false);
    toggleHats();
    expect(hatsActive(hatsView())).toBe(true);
  });

  it("hides hats with the toggle and leaves the switch on", () => {
    applyHats({ ...DEFAULT_HATS, enabled: true });
    toggleHats(false);
    expect(hatsView().settings.enabled).toBe(true);
    expect(hatsActive(hatsView())).toBe(false);
  });

  it("keeps showing across a later change to a row", () => {
    applyHats({ ...DEFAULT_HATS, enabled: true, showOnStart: false });
    toggleHats(true);
    applyHats({ ...DEFAULT_HATS, enabled: true, showOnStart: false, sizeAdjustment: 20 });
    expect(hatsActive(hatsView())).toBe(true);
  });

  it("enters hat mode only while hats show, and leaves it when they hide", () => {
    applyHats({ ...DEFAULT_HATS, enabled: true });
    startTaking();
    expect(hatsView().taking).toEqual({ action: "take", typed: "" });
    toggleHats(false);
    expect(hatsView().taking).toBeNull();
    startTaking();
    expect(hatsView().taking).toBeNull();
  });

  /** Intent: FORK-70 review, preset window keys such as Vim's ⌃P must not swallow hat keys, so hat mode records every key in the main process while it lasts. */
  it("records the window's keys exactly while hat mode lasts", () => {
    applyHats({ ...DEFAULT_HATS, enabled: true });
    startTaking();
    expect(recording).toEqual([true]);
    toggleHats(false);
    expect(recording).toEqual([true, false]);
  });
});

// A later file in the shared unit worker must see no document or window from this file:
// typingInCard.ts would find the stubbed document and then fail on HTMLElement, which this worker does not define.
describe("after the hats state tests", () => {
  it("leaves no stubbed document or window behind for the next test file", () => {
    expect(globalThis.document).toBeUndefined();
    expect(globalThis.window).toBeUndefined();
  });
});
