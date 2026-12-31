import { DEFAULT_HATS } from "@shared/hats";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { useCardFind } from "../../src/renderer/src/cards/cardFind";
import { runCommandServerRequest } from "../../src/renderer/src/commandServer/runRequest";
import {
  allocateOver,
  forgetHats,
  placeHats,
  windowIde,
} from "../../src/renderer/src/hats/hatAllocator";
import { applyHats, resetHats } from "../../src/renderer/src/hats/hatsState";
import { type HatLine, scanHatLines } from "../../src/renderer/src/hats/hatTargets";
import { trackFrame } from "../../src/renderer/src/plugins/frames/frameFocus";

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

/** The fallback a command answered with, which Talon types where the cursor is; none when the window ran it itself. */
export function fallbackOf(answer: { value?: unknown }): unknown {
  const value = answer.value as { fallback?: unknown } | undefined;
  return value?.fallback;
}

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

/** The stand-in page's first line's index in its read, and the height the page draws each line at, in its own pixels. */
const FIRST_CARD_LINE = 3;
const CARD_LINE_PX = 20;

/**
 * Runs `run` over the window's own lines with a stand-in card page's lines put
 * among them by `order`, as the overlay sorts both down the window. `hat` names
 * a word's hat, `asked` holds what the card's page was asked to do, and the
 * page measures each of its lines one `CARD_LINE_PX` row below the one before.
 */
export async function withCardLines(
  html: string,
  order: (own: HatLine[], card: (text: string) => HatLine) => HatLine[],
  run: (
    hat: (word: string) => ReturnType<typeof takeHatTarget>,
    asked: Record<string, unknown>[],
    frame: HTMLIFrameElement,
  ) => Promise<void>,
) {
  mount(html);
  const scan = scanHatLines();
  const frame = document.createElement("iframe");
  document.body.append(frame);
  const asked: Record<string, unknown>[] = [];
  const stop = trackFrame({ current: frame }, {
    hatsAct: async (ask: Record<string, unknown>) => {
      asked.push(ask);
      return "done";
    },
    hatsMeasure: async (_seq: number, at: [number, number, number][]) =>
      at.map(([index, from, to]) => [
        [from * 8, (index - FIRST_CARD_LINE) * CARD_LINE_PX, (to - from) * 8, 16],
      ]),
    hatsReadSeq: () => 7,
    returnFocus: () => {},
  } as never);
  let index = FIRST_CARD_LINE;
  const card = (text: string) =>
    ({
      ...(scan.lines[0] as HatLine),
      text,
      owner: {},
      ownerText: text,
      segments: [],
      shown: { from: 0, to: text.length },
      inFrame: { frame, seq: 7, index: index++, scale: 1, writable: 0 },
    }) as unknown as HatLine;
  try {
    const hats = allocateOver(order(scan.lines, card), DEFAULT_HATS, { x: 0, y: 0 });
    await run(
      (word) => {
        const hat = hats.find((one) => one.token.text === word);
        return takeHatTarget(hat && { style: hat.hatStyle, grapheme: hat.grapheme });
      },
      asked,
      frame,
    );
  } finally {
    stop();
    frame.remove();
    scan.release();
  }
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

/**
 * Says "copy" on a target, and returns the words it handed the clipboard and
 * the boxes its flash drew, measured as the window adds them, since a flash
 * goes after a moment.
 */
export async function copyAndFlash(
  target: Record<string, unknown>,
): Promise<{ copied: string[]; flashed: DOMRect[] }> {
  const copied = vi.spyOn(windowIde.clipboard, "writeText").mockResolvedValue(undefined);
  const flashed: DOMRect[] = [];
  const keep = (records: MutationRecord[]) => {
    for (const record of records)
      for (const node of record.addedNodes)
        if (node instanceof HTMLElement && node.dataset.cursorlessRange === "flash")
          flashed.push(node.getBoundingClientRect());
  };
  const watch = new MutationObserver(keep);
  watch.observe(document.body, { childList: true, subtree: true });
  try {
    const answer = await runCommandServerRequest(
      "cursorless.command",
      [command({ name: "copyToClipboard", target })],
      noCommands,
    );
    expect(answer).toMatchObject({ ran: true, message: "Done" });
    keep(watch.takeRecords());
    return { copied: copied.mock.calls.map(([text]) => text), flashed };
  } finally {
    watch.disconnect();
    copied.mockRestore();
  }
}
