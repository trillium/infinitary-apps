import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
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
const BODY = Array.from(
  { length: PARTS },
  (_, n) =>
    `<p data-part="${n + 1}">Part ${n + 1}. The first plan ships the login fix on Tuesday, and the second waits a week for the billing review so both land together.</p>`,
).join("");

const scroller = (): HTMLElement =>
  document.querySelector('[data-stage-entry="shown"] [data-card-body]') as HTMLElement;

/** The first part whose top lies in the card body's visible band, in the window's own coordinates. */
async function partsInView(): Promise<number[]> {
  const frame = document.querySelector(`iframe[title="${READING} body"]`) as HTMLElement;
  const tops = await inCardBody(
    READING,
    (count: number) =>
      Array.from(
        { length: count },
        (_, at) =>
          (document.querySelector(`[data-part="${at + 1}"]`) as Element).getBoundingClientRect()
            .top,
      ),
    PARTS,
  );
  const band = scroller().getBoundingClientRect();
  const origin = frame.getBoundingClientRect().top;
  return tops.flatMap((top, at) =>
    origin + top >= band.top - 1 && origin + top <= band.bottom ? [at + 1] : [],
  );
}

async function press(label: string): Promise<void> {
  const button = page.getByRole("button", { name: label, exact: true }).query() as HTMLElement;
  button.focus();
  await userEvent.keyboard("{Enter}");
  await stageAtRest();
}

test("the part being read stays in view when a card maximizes into two columns and is restored", async () => {
  const bridge = fakeBridge(await seededHome({ cards: [{ title: READING, body: BODY }] }));
  await page.viewport(1_280, 820);
  await openWindow(bridge);
  await showCard(READING);
  await bodyDrawn(READING);
  const middle = (scroller().scrollHeight - scroller().clientHeight) / 2;
  scroller().scrollTop = middle;
  await new Promise((done) => setTimeout(done, 300));
  const reading = (await partsInView())[0] as number;
  expect(reading, "a part in the middle of the body is the reading place").toBeGreaterThan(1);

  await press(MAXIMIZE_LABEL);
  await expect
    .poll(async () =>
      inCardBody(READING, () => document.documentElement.getAttribute("data-inf-columns")),
    )
    .toBe("");
  await expect
    .poll(async () => (await partsInView()).includes(reading), { message: "maximized" })
    .toBe(true);

  await press(RESTORE_LABEL);
  await expect
    .poll(async () => (await partsInView()).includes(reading), { message: "restored" })
    .toBe(true);
});
