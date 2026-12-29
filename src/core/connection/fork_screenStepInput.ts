import type { ScreenStep } from "@shared/fork_screenStep";
import { contractChange, listsChange } from "./contractChanges";

/**
 * A screen step's `input`, whether it needs pointer or keys, and its
 * `waitsFor`, the card holding its screen (`card-screen-step-input.md`).
 */
export const CARD_SCREEN_STEP_INPUT = contractChange("card-screen-step-input");

type LockFields = Pick<ScreenStep, "input" | "waitsFor">;

/**
 * The step as a side reads it: a desktop or a home that reads a screen step
 * strictly but does not list `card-screen-step-input` refuses a step that
 * carries `input` or `waitsFor`, so it gets the step without them. A phone
 * ignores both fields.
 */
export function stepFor<Step extends LockFields>(step: Step, readsInput: boolean): Step {
  if (readsInput || (step.input === undefined && step.waitsFor === undefined)) return step;
  const { input: _input, waitsFor: _waitsFor, ...rest } = step;
  return rest as Step;
}

/** A card for a home, with its step's `input` only when that home lists the change. */
export function stepForHome<Card extends { screenStep?: LockFields | undefined }>(
  card: Card,
  homeChanges: readonly string[] | null,
): Card {
  if (!card.screenStep) return card;
  const step = stepFor(card.screenStep, listsChange(homeChanges, CARD_SCREEN_STEP_INPUT));
  return step === card.screenStep ? card : { ...card, screenStep: step };
}

/** A card search answer for a view, each row's step without `input` or `waitsFor` when that view does not read them. */
export function searchRowsFor(value: unknown, readsInput: boolean): unknown {
  if (readsInput || typeof value !== "object" || value === null || !("cards" in value))
    return value;
  const answer = value as { cards: unknown };
  if (!Array.isArray(answer.cards)) return value;
  return {
    ...answer,
    cards: answer.cards.map((row: { screenStep?: LockFields }) =>
      row?.screenStep ? { ...row, screenStep: stepFor(row.screenStep, false) } : row,
    ),
  };
}
