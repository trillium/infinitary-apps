import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { spacerPx } from "../../src/renderer/src/app/stage/fork_readingRoom";
import { MAXIMIZE_LABEL, RESTORE_LABEL } from "../../src/renderer/src/design/cards/cardSizeWords";
import { fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import { bodyDrawn, inCardBody, showCard, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * Intent (FORK-1519's approved plan, part 1; the card-maximize journey's own promise, "its
 * reading place intact"): the part a person is reading is still in view after the card maximizes
 * into two columns and after it is restored, wherever in a long body they were reading.
 */

const READING = "Compare the two launch plans";
const PARTS = 24;
const sentence = (n: number): string =>
  `Part ${n}. The first plan ships the login fix on Tuesday, and the second waits a week for the billing review so both land together.`;
// Parts 5 to 20 are the items of one list, a single flow part of the body and taller than the card's visible band.
const BODY = [
  ...Array.from({ length: 4 }, (_, n) => `<p data-part="${n + 1}">${sentence(n + 1)}</p>`),
  `<ul>${Array.from({ length: 16 }, (_, n) => `<li data-part="${n + 5}">${sentence(n + 5)}</li>`).join("")}</ul>`,
  ...Array.from({ length: 4 }, (_, n) => `<p data-part="${n + 21}">${sentence(n + 21)}</p>`),
].join("");

const scroller = (): HTMLElement =>
  document.querySelector('[data-stage-entry="shown"] [data-card-body]') as HTMLElement;

/** Each part's top and bottom in the window's own coordinates, with the card body's visible band. */
async function placed(): Promise<{ at: number; top: number; bottom: number }[]> {
  const frame = document.querySelector(`iframe[title="${READING} body"]`) as HTMLElement;
  const rects = await inCardBody(
    READING,
    (count: number) =>
      Array.from({ length: count }, (_, at) => {
        const rect = (
          document.querySelector(`[data-part="${at + 1}"]`) as Element
        ).getBoundingClientRect();
        return { at: at + 1, top: rect.top, bottom: rect.bottom };
      }),
    PARTS,
  );
  const origin = frame.getBoundingClientRect().top;
  return rects.map((rect) => ({
    at: rect.at,
    top: origin + rect.top,
    bottom: origin + rect.bottom,
  }));
}

/** The part a person is reading: the first one with any of itself in the card body's visible band. */
async function readingPart(): Promise<number> {
  const band = scroller().getBoundingClientRect();
  return (await placed()).find((part) => part.bottom > band.top && part.top < band.bottom)?.at ?? 0;
}

/** Whether a part starts inside the card body's visible band. */
async function startsInView(at: number): Promise<boolean> {
  const band = scroller().getBoundingClientRect();
  const part = (await placed()).find((each) => each.at === at);
  return part !== undefined && part.top >= band.top - 1 && part.top <= band.bottom;
}

async function press(label: string): Promise<void> {
  const button = page.getByRole("button", { name: label, exact: true }).query() as HTMLElement;
  button.focus();
  await userEvent.keyboard("{Enter}");
  await stageAtRest();
}

test("the part being read stays in view when a card maximizes into two columns and is restored", {
  timeout: 90000,
}, async () => {
  const bridge = fakeBridge(await seededHome({ cards: [{ title: READING, body: BODY }] }));
  await page.viewport(1_280, 820);
  await openWindow(bridge);
  await showCard(READING);
  await bodyDrawn(READING);

  // Read from the middle (inside the list) and from near the end, where a restore that
  // scrolls before the frame has grown back is clamped short.
  for (const [where, share] of [
    ["the middle", 0.5],
    ["near the end", 0.92],
  ] as const) {
    scroller().scrollTop = (scroller().scrollHeight - scroller().clientHeight) * share;
    await new Promise((done) => setTimeout(done, 300));
    const reading = await readingPart();
    expect(reading, `a part ${where} of the body is the reading place`).toBeGreaterThan(1);

    await press(MAXIMIZE_LABEL);
    await expect
      .poll(async () =>
        inCardBody(READING, () => document.documentElement.getAttribute("data-inf-columns")),
      )
      .toBe("");
    await expect
      .poll(async () => await startsInView(reading), {
        message: `maximized, read from ${where}`,
      })
      .toBe(true);

    await press(RESTORE_LABEL);
    await expect
      .poll(async () => await startsInView(reading), {
        message: `restored, read from ${where}`,
      })
      .toBe(true);
  }

  // Read on in two columns after the maximize place window closes, then restore from
  // several depths: the restored card must keep the part that was being read.
  for (const [where, share] of [
    ["the middle", 0.5],
    ["three quarters", 0.78],
    ["near the end", 0.92],
  ] as const) {
    bridge.push("inf:keyboard:command", { command: "cards.maximize" });
    await stageAtRest();
    await expect
      .poll(async () =>
        inCardBody(READING, () => document.documentElement.getAttribute("data-inf-columns")),
      )
      .toBe("");
    await new Promise((done) => setTimeout(done, 1700));
    // From the card's top: a place within a few px of where Maximize put the card is no reading on, and the part
    // kept from before, which may stand at the top of the second column, is rightly the one Restore keeps.
    scroller().scrollTop = 0;
    await new Promise((done) => setTimeout(done, 300));
    // A share of the way through the words: the bars leave as it is read down, and the room they give up stands
    // above the words (`spacerPx`), so the place read on to is asked for on the way.
    const left = () => {
      const body = scroller();
      const filler = spacerPx(body, "filler");
      const range = body.scrollHeight - body.clientHeight - filler - spacerPx(body, "foot");
      return filler + range * share - body.scrollTop;
    };
    while (Math.abs(left()) > 1) {
      scroller().scrollTop += Math.sign(left()) * Math.min(24, Math.abs(left()));
      await new Promise((done) => setTimeout(done, 50));
    }
    await new Promise((done) => setTimeout(done, 300));
    const band = scroller().getBoundingClientRect();
    const deep =
      (await placed()).find((part) => part.top >= band.top - 1 && part.top <= band.bottom)?.at ?? 0;
    expect(deep, `a part ${where} of the body is the reading place`).toBeGreaterThan(1);

    bridge.push("inf:keyboard:command", { command: "cards.maximize" });
    await stageAtRest();
    await expect
      .poll(() =>
        inCardBody(READING, () => document.documentElement.getAttribute("data-inf-columns")),
      )
      .toBeNull();
    await expect
      .poll(async () => await startsInView(deep), {
        message: `restored, read on in two columns from ${where}`,
      })
      .toBe(true);
  }
});
