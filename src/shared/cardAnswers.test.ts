import { expect, test } from "vitest";
import { type CardAnswer, lockedCopyAnswers } from "./cardAnswers";

// The captain's choice on the review of FORK-513 (canvas-answers: "read-only"): the phones' card canvas shows the picks
// made on the card, locked, and nothing as picked that was not.
const picked: CardAnswer = { name: "layout", values: ["b"], labels: ["Layout B"], changed: true };
const skipped: CardAnswer = {
  name: "careful",
  values: ["yes"],
  labels: ["Yes"],
  changed: false,
  skipped: true,
};

test("a locked copy of an open card draws no skipped question's Default as a pick", () => {
  expect(lockedCopyAnswers([picked, skipped], false)).toEqual([picked]);
});

test("a locked copy of a past card draws the Default its skip sent", () => {
  expect(lockedCopyAnswers([picked, skipped], true)).toEqual([picked, skipped]);
});
