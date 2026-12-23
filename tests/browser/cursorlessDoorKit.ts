import { DEFAULT_HATS } from "@shared/hats";
import { afterEach, beforeEach, expect } from "vitest";
import { useCardFind } from "../../src/renderer/src/cards/cardFind";
import { forgetHats, placeHats } from "../../src/renderer/src/hats/hatAllocator";
import { applyHats, resetHats } from "../../src/renderer/src/hats/hatsState";
import { scanHatLines } from "../../src/renderer/src/hats/hatTargets";

/** The page, the hats and the commands the Talon door's browser tests share (cursorless-door*.test.ts). */

const mounted: HTMLElement[] = [];

export function mount(html: string): HTMLElement {
  const root = document.createElement("div");
  root.style.font = "16px monospace";
  root.innerHTML = html;
  document.body.append(root);
  mounted.push(root);
  return root;
}

/** What the overlay does on each scan: place the hats and keep the placement for the engine. */
export function drawHats() {
  const scan = scanHatLines();
  const placed = placeHats(scan, DEFAULT_HATS, { x: 0, y: 0 });
  scan.release();
  return placed;
}

export const noCommands = async () => ({ ran: false, message: "no window command in this test" });

/** Sets the hats on for each test and clears the page, selection, ranges and card find after it. */
export function installDoorPage() {
  beforeEach(() => {
    resetHats();
    applyHats({ ...DEFAULT_HATS, enabled: true, showOnStart: true });
    forgetHats();
  });

  afterEach(() => {
    for (const root of mounted.splice(0)) root.remove();
    window.getSelection()?.removeAllRanges();
    document.querySelector("[data-cursorless-ranges]")?.remove();
    useCardFind.setState({ open: false, words: "", current: 0, total: 0, focus: 0, found: null });
  });
}

export function takeHatTarget(hat: { style: string; grapheme: string } | undefined) {
  return {
    type: "primitive",
    mark: {
      type: "decoratedSymbol",
      symbolColor: hat?.style ?? "",
      character: hat?.grapheme ?? "",
    },
  };
}

/** The hat on a word, as the overlay drew it, as a Cursorless mark. */
export function hatOn(word: string) {
  const hat = drawHats().find((placed) => placed.word === word);
  expect(hat, `a hat on ${word}`).toBeDefined();
  return takeHatTarget(hat);
}

export function command(action: Record<string, unknown>) {
  return { version: 7, spokenForm: "", usePrePhraseSnapshot: false, action };
}

const later = () => new Promise<void>((done) => setTimeout(done, 5));

/** Talon's phrase-start signal as the door hands it over: the moment the phrase began. */
export async function phraseBegins(): Promise<{ clipboard: string; prePhrase: string }> {
  await later();
  const prePhrase = String(Date.now());
  await later();
  return { clipboard: "", prePhrase };
}
