import type { ScreenShown } from "@shared/screens";
import { expect, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { FakeBridge } from "./bridge";
import { cardBodyFrame, inCardBody, inShown } from "./stack";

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
 * are lit. It takes the card of ./card-sections.test.ts at rest, at its top,
 * and its last section, which no fold holds: the page keeps its height, so a
 * reported place is the scroll it was read at.
 */
export async function litWhileReporting(
  bridge: FakeBridge,
  title: string,
  card: { cardId: string; version: string },
): Promise<void> {
  const places: NonNullable<ScreenShown["place"]>[] = [];
  bridge.answer("inf:screens:shown", (shown) => {
    if (shown.place) places.push(shown.place);
    return { ok: true };
  });
  const scroller = inShown("[data-card-body]");
  /** Waits until the window has reported the place the card is scrolled to, and answers the heading it names. */
  const reported = async (): Promise<string | undefined> => {
    const off = () => (places.at(-1)?.top ?? -1) - scroller.scrollTop / scroller.scrollHeight;
    await expect.poll(() => Math.abs(off())).toBeLessThan(0.01);
    return places.at(-1)?.heading;
  };
  const scrolledTo = (top: number) => {
    scroller.scrollTop = top;
    return reported();
  };

  const { FrameController } = await import("../../src/renderer/src/plugins/frames/frameController");
  const { showCardSection } = await import("../../src/renderer/src/cards/cardSection");
  const { findSection, findMark } = FrameController.prototype;
  const headings: (string | undefined)[] = [];
  const finding = vi
    .spyOn(FrameController.prototype, "findSection")
    .mockImplementation(async function (this: InstanceType<typeof FrameController>, ...asked) {
      headings.push(await scrolledTo(300));
      return findSection.apply(this, asked);
    });
  const marking = vi
    .spyOn(FrameController.prototype, "findMark")
    .mockImplementation(async function (this: InstanceType<typeof FrameController>, ...asked) {
      if (asked[1].length > 0) headings.push(await scrolledTo(500));
      return findMark.apply(this, asked);
    });
  try {
    const shown = await showCardSection({
      ...card,
      section: { kind: "heading", name: "What changes", nth: 2, of: 2 },
      words: "on the phone, line 2",
    });
    expect(shown).toEqual({ shown: true, words: "lit" });
  } finally {
    finding.mockRestore();
    marking.mockRestore();
  }
  // The move's own scroll rests too, and the window reports where it ended.
  await expect.poll(() => scroller.scrollTop).toBeGreaterThan(500);
  headings.push(await reported());
  expect(headings).toEqual(["What changes", "What changes", "What changes"]);

  const lit = () =>
    inCardBody(title, () => (CSS.highlights.get("inf-find-current")?.size ?? 0) > 0);
  expect(await lit()).toBe(true);
  cardBodyFrame(title)?.focus();
  await userEvent.keyboard("{Shift}");
  await expect.poll(lit).toBe(false);
}
