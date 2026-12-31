import { DEFAULT_HATS } from "@shared/hats";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { runCommandServerRequest } from "../../src/renderer/src/commandServer/runRequest";
import { HatsOverlay } from "../../src/renderer/src/hats/HatsOverlay";
import {
  applyHats,
  clearHatNotice,
  releaseRescan,
  rescanHats,
  resetHats,
  showHatNotice,
  startTaking,
  toggleHats,
} from "../../src/renderer/src/hats/hatsState";
import { trackFrame } from "../../src/renderer/src/plugins/frames/frameFocus";

/**
 * Intent: the review of FORK-57 and docs/hats.md: a card's page that answers
 * late or never costs only its own hats, a card's hat stays on its word and
 * on screen across a rescan, and hat mode holds its keys until the page has
 * been read again, then runs them against the hats that read made. Escape
 * leaves at once. The page here is a stand-in controller whose answers the
 * test releases.
 */

type Pending = { resolve: (answer: unknown) => void };
const reads: Pending[] = [];
const acts: { word: string; act: string }[] = [];
let heard: ((press: unknown) => void) | null = null;
let root: Root;

const CARD = {
  owner: 1,
  base: 0,
  text: "card word",
  from: 0,
  to: 9,
  top: 4,
  left: 4,
  font: 16,
  field: 0,
};
const controller = {
  hatsRead: () => new Promise((resolve) => reads.push({ resolve })),
  hatsPlace: async (_seq: number, at: [number, number][]) =>
    at.map(([, offset]) => [10 + offset * 9, 14]),
  hatsAct: async (ask: { word: string; act: string }) => {
    acts.push(ask);
    return "done";
  },
  // Line height for hats gives the page its own spacing back as the overlay goes; this page has no lines of its own to space.
  hatsSpace: () => {},
};
const answer = (seq: number) => ({ seq, lines: [CARD], values: [] });
const settle = () => act(() => new Promise((done) => setTimeout(done, 400)));
const hatOf = (word: string) =>
  [...document.querySelectorAll<HTMLElement>("[data-hats-overlay] [data-hat]")].find(
    (hat) => hat.dataset.hatWord === word,
  );

beforeEach(async () => {
  reads.length = 0;
  acts.length = 0;
  heard = null;
  Object.assign(window, {
    infinitary: {
      keyboard: {
        record: async () => {},
        onRecorded: (listener: (press: unknown) => void) => {
          heard = listener;
          return () => {
            heard = null;
          };
        },
      },
      settings: {
        onHats: () => () => {},
        getHats: () => new Promise(() => {}),
        onCursorlessEngine: () => () => {},
        getCursorlessEngine: () => new Promise(() => {}),
      },
    },
  });
  document.body.innerHTML = `<p style="font:16px monospace;margin:8px">alpha beta</p>
    <iframe style="position:fixed;left:50px;top:200px;width:300px;height:100px;border:0"></iframe>`;
  resetHats();
  applyHats(DEFAULT_HATS);
  const frame = document.querySelector("iframe") as HTMLIFrameElement;
  trackFrame({ current: frame }, controller as never);
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<HatsOverlay />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

test("a page that never answers costs only its own hats", async () => {
  await settle();
  expect(reads.length).toBeGreaterThan(0);
  expect(hatOf("alpha")).toBeTruthy();
  expect(hatOf("card")).toBeUndefined();
});

test("a card's hat stays drawn and keeps its letter while the page is read again", async () => {
  await settle();
  await act(async () => reads.at(-1)?.resolve(answer(1)));
  await settle();
  const before = hatOf("card")?.dataset.hat;
  expect(before).toBeTruthy();
  await act(async () => window.dispatchEvent(new Event("resize")));
  await settle();
  expect(reads.length).toBeGreaterThan(1);
  expect(hatOf("card")?.dataset.hat).toBe(before);
  await act(async () => reads.at(-1)?.resolve(answer(2)));
  await settle();
  expect(hatOf("card")?.dataset.hat).toBe(before);
});

test("a card's hats go when its frame closes, and the window's own stay", async () => {
  await settle();
  await act(async () => reads.at(-1)?.resolve(answer(1)));
  await settle();
  expect(hatOf("card")).toBeTruthy();
  await act(async () => document.querySelector("iframe")?.remove());
  await settle();
  expect(hatOf("card")).toBeUndefined();
  expect(hatOf("alpha")).toBeTruthy();
});

test("hat mode runs keys sent before the page answered against the hats of its fresh read, and Escape leaves at once", async () => {
  await settle();
  await act(async () => reads.at(-1)?.resolve(answer(1)));
  await settle();
  const [, grapheme] = (hatOf("card")?.dataset.hat ?? "").split("-");
  expect(grapheme).toBeTruthy();
  await act(async () => startTaking());
  await settle();
  const key = (char: string, extra = {}) => ({
    key: char,
    code: `Key${char.toUpperCase()}`,
    meta: false,
    ctrl: false,
    alt: false,
    shift: false,
    ...extra,
  });
  // The burst arrives while the page's read is still pending.
  await act(async () => heard?.(key(grapheme as string)));
  expect(acts).toEqual([]);
  await act(async () => reads.at(-1)?.resolve(answer(2)));
  await settle();
  expect(acts.map((one) => [one.act, one.word])).toEqual([["take", "card"]]);

  await act(async () => startTaking());
  await settle();
  await act(async () => heard?.(key("Escape", { code: "Escape" })));
  await settle();
  expect(document.querySelector("[data-hats-status]")).toBeNull();
});

/**
 * Intent: the panel take in tests/e2e/cursorless-frame-hats.spec.ts read a
 * panel's hat while hat mode's fresh read was still out, so the page's hats
 * drawn were its last read's, and the key met the frozen hats, which gave that
 * hat to another word. The overlay marks hat mode's hats frozen only once that
 * read has landed, and a new hat mode starts without the mark.
 */
test("hat mode marks its hats frozen only once the page's fresh read has landed", async () => {
  const overlay = () => document.querySelector("[data-hats-overlay]");
  await settle();
  await act(async () => reads.at(-1)?.resolve(answer(1)));
  await settle();
  expect(overlay()?.hasAttribute("data-hats-frozen")).toBe(false);
  for (const seq of [2, 3]) {
    await act(async () => startTaking());
    await settle();
    expect(overlay()?.hasAttribute("data-hats-frozen")).toBe(false);
    await act(async () => reads.at(-1)?.resolve(answer(seq)));
    await settle();
    expect(overlay()?.hasAttribute("data-hats-frozen")).toBe(true);
    await act(async () =>
      heard?.({
        key: "Escape",
        code: "Escape",
        meta: false,
        ctrl: false,
        alt: false,
        shift: false,
      }),
    );
    expect(document.querySelector("[data-hats-status]")).toBeNull();
    expect(overlay()?.hasAttribute("data-hats-frozen")).toBe(false);
  }
});

/** Intent (the review of FORK-57): a Talon command waits for one round of reads, never for the window to go still. */
test("a command's rescan resolves with the round that follows it while changes keep asking for rounds", async () => {
  await settle();
  const landed = rescanHats();
  let done = false;
  void landed.then(() => {
    done = true;
  });
  // The changes keep coming while the page's read is out.
  for (let i = 0; i < 4; i++) {
    await act(async () => window.dispatchEvent(new Event("resize")));
    await act(() => new Promise((wait) => setTimeout(wait, 150)));
  }
  expect(done).toBe(false);
  // The round already out lands first; the command waits for the one after its call.
  await act(async () => reads.at(-1)?.resolve(answer(5)));
  await settle();
  expect(done).toBe(false);
  const asked = reads.length;
  await act(async () => reads.at(-1)?.resolve(answer(6)));
  await landed;
  expect(done).toBe(true);
  // The changes held back run once the command ends, not before.
  await settle();
  expect(reads.length).toBe(asked);
  releaseRescan();
  await settle();
  expect(reads.length).toBeGreaterThan(asked);
});

/** Intent (the review of FORK-57): a recompute request only measures again, so a change after it still starts a read at once. */
test("a window change after a recompute request starts a new read without a release", async () => {
  await settle();
  void rescanHats(false);
  await act(async () => reads.at(-1)?.resolve(answer(7)));
  await settle();
  await act(async () => window.dispatchEvent(new Event("resize")));
  const asked = reads.length;
  // The round out lands, and the change that came meanwhile starts the next with no release.
  await act(async () => reads.at(-1)?.resolve(answer(8)));
  await settle();
  expect(reads.length).toBeGreaterThan(asked);
});

/**
 * Intent (the captain's Dec 17 words, "refusals show in the hat status line"):
 * a refused spoken command says why in the status line, hats showing or hidden.
 */
test("a refused command shows its words in the status line, with hats hidden too", async () => {
  await settle();
  await act(async () => showHatNotice("Annotate reaches the words in a card's body"));
  expect(document.querySelector("[data-hats-status]")?.textContent).toBe(
    "Annotate reaches the words in a card's body",
  );
  await act(async () => toggleHats(false));
  await act(async () => showHatNotice("That word moved; say it again"));
  expect(document.querySelector("[data-hats-status]")?.textContent).toBe(
    "That word moved; say it again",
  );
  await act(async () => clearHatNotice());
  expect(document.querySelector("[data-hats-status]")).toBeNull();
});

/**
 * Intent (FORK-909, the captain: "we will need to recalculate hats based on cursor position"): hats rank
 * from the cursor, so a hat read just after the cursor moves can be one the next round gives away. Talon's
 * recompute answers only once the read it started has landed, so a hat read after its answer is the one a
 * command then names.
 */
test("a recompute request answers once the read it started has landed", async () => {
  await settle();
  await act(async () => reads.at(-1)?.resolve(answer(9)));
  await settle();
  const asked = reads.length;
  let answered = false;
  const request = runCommandServerRequest("cursorless.recomputeDecorations", [], async () => ({
    ran: false,
    message: "no window command here",
  })).then((result) => {
    answered = true;
    return result;
  });
  await settle();
  expect(reads.length).toBe(asked + 1);
  expect(answered).toBe(false);
  await act(async () => reads.at(-1)?.resolve(answer(10)));
  expect(await request).toEqual({ ran: true, message: "Done" });
  expect(answered).toBe(true);
});
