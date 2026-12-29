import { describe, expect, it } from "vitest";
import {
  CARD_ID_MAX_CHARS,
  CARD_IDS_PER_READ,
  cardIdParts,
  cardIdsIn,
  namedCardSchema,
} from "./cardRefs";

// Card ids as the first mate writes them in the chat (INA-280's plan, part 1):
// real shapes from replies, `card-fm-…` and `card-<task id>-<slug>`.

describe("cardIdsIn", () => {
  it("finds each id once, in order, ending an id at sentence punctuation", () => {
    expect(
      cardIdsIn(
        "Plan card card-fm-165-fe1b84 is up. See card-d649bbea-ask-fork-pr-short-name-links, then card-fm-157-5404fe: held; (card-fm-165-fe1b84).",
      ),
    ).toEqual([
      "card-fm-165-fe1b84",
      "card-d649bbea-ask-fork-pr-short-name-links",
      "card-fm-157-5404fe",
    ]);
  });

  it("leaves words that only look like part of an id", () => {
    expect(
      cardIdsIn("xcard-fm-1 Card-fm-1 card-fm-1_x card-FM-1 card- card--a card-a--b mycard-a-b"),
    ).toEqual([]);
  });

  it("leaves an id longer than a card id can be", () => {
    expect(cardIdsIn(`card-${"a".repeat(CARD_ID_MAX_CHARS)}`)).toEqual([]);
    expect(cardIdsIn(`card-${"a".repeat(CARD_ID_MAX_CHARS - 5)}`)).toHaveLength(1);
  });

  it("stops at the ids one read carries", () => {
    const text = Array.from({ length: CARD_IDS_PER_READ + 3 }, (_, n) => `card-fm-${n}`).join(" ");
    expect(cardIdsIn(text)).toHaveLength(CARD_IDS_PER_READ);
  });
});

describe("cardIdParts", () => {
  it("cuts out only the ids it is told to link and keeps every other word as written", () => {
    const kept = new Set(["card-fm-165-fe1b84"]);
    expect(
      cardIdParts("Open card-fm-165-fe1b84: not card-in-front or card-fm-165-fe1b84-x.", (id) =>
        kept.has(id),
      ),
    ).toEqual([
      { text: "Open " },
      { card: "card-fm-165-fe1b84" },
      { text: ": not card-in-front or card-fm-165-fe1b84-x." },
    ]);
  });

  it("keeps words with no linked id whole", () => {
    expect(cardIdParts("card-in-front stays", () => false)).toEqual([
      { text: "card-in-front stays" },
    ]);
    expect(cardIdParts("", () => true)).toEqual([]);
  });
});

describe("namedCardSchema", () => {
  it("takes the three places and refuses another", () => {
    for (const place of ["stage", "aside", "ended"]) {
      expect(namedCardSchema.safeParse({ id: "card-fm-1", title: "T", place }).success).toBe(true);
    }
    expect(namedCardSchema.safeParse({ id: "card-fm-1", title: "T", place: "gone" }).success).toBe(
      false,
    );
  });
});
