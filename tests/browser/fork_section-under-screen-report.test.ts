import type { ScreenShown } from "@shared/screens";
import { beforeAll, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, cardBodyFrame, inCardBody, inShown, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * The window's own screen report never costs a person the words they asked to
 * see lit (docs/live-voice/sections.md, "The move"; docs/screens.md, "Moving
 * what a screen shows"). The bug this holds: 300 ms after a scroll rests the
 * window reads the front card's headings to say where the person is, and that
 * read took the page's find over. A section move under way then said its words
 * were not there, now and then, and a phrase already lit no longer went with a
 * key pressed in the card.
 *
 * Here the real report reads the real card page at each point of a real move:
 * before the page finds the section, before it lights the words, and once they
 * are lit. Each time the report still names the heading in view.
 */

const TITLE = "Where notes and markers are stored";
const lines = (count: number, words: string) =>
  Array.from({ length: count }, (_, i) => `<p>${words}, line ${i + 1}.</p>`).join("");
const BODY = `
<h2>What changes</h2>${lines(30, "Each marker keeps its place")}
<h2>Storage format</h2><p>One row per marker.</p>${lines(40, "The row keeps its card")}
`;
const WORDS = "one row per marker";

const lit = () => inCardBody(TITLE, () => (CSS.highlights.get("inf-find-current")?.size ?? 0) > 0);

const places: NonNullable<ScreenShown["place"]>[] = [];

beforeAll(async () => {
  const home = subscribed(
    await seededHome({ title: TITLE, body: BODY, lifecycleId: "life-1", offerId: "offer-1" }),
  );
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  bridge.answer("inf:screens:shown", (shown) => {
    if (shown.place) places.push(shown.place);
    return { ok: true };
  });
  await page.viewport(1280, 720);
  await openWindow(bridge);
});

/** Scrolls the card to `top` as the person would, and answers the heading the window then reports in view. */
async function reportedAt(top: number): Promise<string | undefined> {
  const scroller = inShown("[data-card-body]");
  scroller.scrollTop = top;
  const share = top / scroller.scrollHeight;
  await expect.poll(() => Math.abs((places.at(-1)?.top ?? 0) - share)).toBeLessThan(0.01);
  return places.at(-1)?.heading;
}

test("words lit in a section stay lit while the window reports its place, until a key pressed in the card", async () => {
  await bodyDrawn(TITLE);
  await stageAtRest();
  const { FrameController } = await import("../../src/renderer/src/plugins/frames/frameController");
  const { showCardSection } = await import("../../src/renderer/src/cards/cardSection");
  const { findSection, findMark } = FrameController.prototype;
  const headings: (string | undefined)[] = [];
  const finding = vi
    .spyOn(FrameController.prototype, "findSection")
    .mockImplementation(async function (this: InstanceType<typeof FrameController>, ...asked) {
      headings.push(await reportedAt(200));
      return findSection.apply(this, asked);
    });
  const marking = vi
    .spyOn(FrameController.prototype, "findMark")
    .mockImplementation(async function (this: InstanceType<typeof FrameController>, ...asked) {
      if (asked[1].length > 0) headings.push(await reportedAt(400));
      return findMark.apply(this, asked);
    });
  try {
    const shown = await showCardSection({
      cardId: "card-markers",
      version: "offer-1/life-1",
      section: { kind: "heading", name: "Storage format", nth: 1, of: 1 },
      words: WORDS,
    });
    expect(shown).toEqual({ shown: true, words: "lit" });
  } finally {
    finding.mockRestore();
    marking.mockRestore();
  }
  expect(headings).toEqual(["What changes", "What changes"]);

  // The move's own scroll rests, and the window reports the section it came to.
  await expect.poll(() => places.at(-1)?.heading).toBe("Storage format");
  expect(await lit()).toBe(true);
  cardBodyFrame(TITLE)?.focus();
  await userEvent.keyboard("{Shift}");
  await expect.poll(lit).toBe(false);
});
