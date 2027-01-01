import { type At, encodeMove, MOVE_WORDS, SCREEN_MOVE_COMMANDS } from "@shared/fork_screenMoves";
import { expect, vi } from "vitest";
import { inCardBody } from "./stack";

/**
 * A program's scroll to a heading or an anchor of the card in front lands
 * there while the person has Find in this card open, and Find keeps its words,
 * count, current match and lit matches (docs/screens.md, "Moving what a screen
 * shows"). The bug this holds: with Find open the scroll read the page's
 * headings without taking its one finding over, then asked the page to
 * mark a heading of a read that never was, and told the program there is no
 * such heading. The mark of a scroll made just before Find opened also took
 * Find's finding with it when it ended.
 *
 * It takes the card of ./card-sections.test.ts at rest, at its top: one
 * heading the card draws, and a heading and a fold a closed fold holds.
 */

const WORDS = "What the plan answers";
/** The card's opening draws the words once in each of its eight lines. */
const MATCHES = 8;

/** Read inside the card's frame: how many matches are lit, and the line that holds the current one. */
const litNow = () => {
  const current = [...(CSS.highlights.get("inf-find-current") ?? [])][0] as Range | undefined;
  return {
    matches: CSS.highlights.get("inf-find")?.size ?? 0,
    current: current?.startContainer.parentElement?.textContent ?? null,
  };
};

export async function scrollsWithFindOpen(
  title: string,
  card: {
    atRest: () => Promise<void>;
    /** How far below the top of the card's sight the element with that id stands. */
    below: (id: string) => Promise<number>;
    openFolds: () => Promise<string[]>;
  },
): Promise<void> {
  const { closeCardFind, openCardFind, setCardFindWords, stepCardFind, useCardFind } = await import(
    "../../src/renderer/src/cards/cardFind"
  );
  const { answerWindowRun } = await import("../../src/renderer/src/app/shellCommands");
  const { MARK_MS } = await import("../../src/renderer/src/app/fork_screenPlace");
  const scrollTo = (to: At) =>
    answerWindowRun({
      kind: "run",
      command: SCREEN_MOVE_COMMANDS.scroll,
      target: encodeMove({ move: "scroll", by: "claude", to, instant: true }),
    });
  const lit = () => inCardBody(title, litNow);

  await card.atRest();
  setCardFindWords(WORDS);
  openCardFind(false);
  await expect.poll(lit).toEqual({ matches: MATCHES, current: `${WORDS}, line 1.` });
  stepCardFind(1);
  const second = { matches: MATCHES, current: `${WORDS}, line 2.` };
  await expect.poll(lit).toEqual(second);
  const find = useCardFind.getState();
  expect(find).toMatchObject({ open: true, words: WORDS, current: 1, total: MATCHES });

  const points = [
    { to: { heading: "What changes" }, id: "changes", opens: [] },
    { to: { heading: "Migration" }, id: "migration", opens: ["builder"] },
    { to: { anchor: "storage" }, id: "storage", opens: ["builder", "storage"] },
  ];
  for (const { to, id, opens } of points) {
    await card.atRest();
    expect(await scrollTo(to), id).toMatchObject({ ran: true, message: MOVE_WORDS.scrolled });
    // The space a scroll leaves over its point is `--space-6`, 32 pixels.
    expect(Math.round(await card.below(id)), id).toBe(32);
    expect(await card.openFolds(), id).toEqual(opens);
    expect(useCardFind.getState(), id).toEqual(find);
    expect(await lit(), id).toEqual(second);
  }
  // The page still holds Find's own finding, so a step moves the current match.
  stepCardFind(1);
  await expect.poll(lit).toEqual({ matches: MATCHES, current: `${WORDS}, line 3.` });
  closeCardFind();
  await expect.poll(lit).toEqual({ matches: 0, current: null });

  // Find opened while the mark of a scroll just made is still drawn: the mark's end leaves the page's finding to Find, which still steps.
  await card.atRest();
  const timers = vi.spyOn(window, "setTimeout");
  expect(await scrollTo({ heading: "What changes" })).toMatchObject({ ran: true });
  const ends = timers.mock.calls.flatMap(([end, after]) => (after === MARK_MS ? [end] : []));
  timers.mockRestore();
  expect(ends).toHaveLength(1);
  openCardFind(false);
  await expect.poll(lit).toEqual({ matches: MATCHES, current: `${WORDS}, line 1.` });
  for (const end of ends) if (typeof end === "function") end();
  stepCardFind(1);
  await expect.poll(lit).toEqual(second);
  closeCardFind();
  await expect.poll(lit).toEqual({ matches: 0, current: null });
}
