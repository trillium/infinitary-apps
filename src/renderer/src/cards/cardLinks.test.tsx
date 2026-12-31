import type { NamedCard } from "@shared/cardRefs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

/**
 * The captain asked for a card id in the chat to become a link (INA-280's
 * plan, part 1): the window asks the computer which ids it keeps in one read
 * for every id the words write, and only an id it answers is drawn as a link.
 */

let pushed: (() => void) | null = null;
const unsubscribe = vi.fn(() => {
  pushed = null;
});
let kept: NamedCard[] = [];
const named = vi.fn(async (_ids: readonly string[]) => kept);
const onCards = vi.fn((listener: () => void) => {
  pushed = listener;
  return unsubscribe;
});
vi.stubGlobal("window", { infinitary: { cards: { named, onCards } } });

const { cardIdIndex } = await import("./cardLinks");
const { LinkedText } = await import("./LinkedText");

const answer: NamedCard[] = [
  { id: "card-fm-165-fe1b84", title: "Plan: card references become links", place: "stage" },
];

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  named.mockClear();
  onCards.mockClear();
  unsubscribe.mockClear();
  kept = [];
});

// The unit files of one worker share their globals, so a later file would draw with this window.
afterAll(() => vi.unstubAllGlobals());

describe("the window's card id store", () => {
  it("reads every wanted id once, together, again on a push, and stops when the last asker lets go", async () => {
    kept = answer;
    const first = cardIdIndex.watch(["card-fm-165-fe1b84", "card-in-front"]);
    const second = cardIdIndex.watch(["card-fm-165-fe1b84"]);
    await settled();
    expect(named).toHaveBeenCalledTimes(1);
    expect(named.mock.calls[0]?.[0]).toEqual(["card-fm-165-fe1b84", "card-in-front"]);
    expect(cardIdIndex.card("card-fm-165-fe1b84")?.title).toBe(
      "Plan: card references become links",
    );
    expect(cardIdIndex.card("card-in-front")).toBeUndefined();
    kept = [];
    pushed?.();
    await settled();
    expect(named).toHaveBeenCalledTimes(2);
    expect(cardIdIndex.card("card-fm-165-fe1b84")).toBeUndefined();
    first();
    second();
    await settled();
    expect(unsubscribe).toHaveBeenCalled();
  });
});

describe("words with card ids", () => {
  it("draws only an id the computer named as a link, and leaves card-in-front as words", async () => {
    kept = answer;
    const release = cardIdIndex.watch(["card-fm-165-fe1b84"]);
    await settled();
    const markup = renderToStaticMarkup(
      <LinkedText text="Plan card card-fm-165-fe1b84: the card-in-front rule stays plain." />,
    );
    expect(markup).toContain('data-card-link="card-fm-165-fe1b84"');
    expect(markup).toContain('title="Plan: card references become links"');
    expect(markup).toContain(">card-fm-165-fe1b84</button>: the card-in-front rule stays plain.");
    expect(markup).not.toContain('data-card-link="card-in-front"');
    release();
  });
});
