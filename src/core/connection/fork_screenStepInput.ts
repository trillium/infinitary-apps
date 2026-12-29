import type { ScreenStep } from "@shared/fork_screenStep";
import { contractChange, listsChange } from "./contractChanges";

/** A screen step's `input`, whether it needs pointer or keys (`card-screen-step-input.md`). */
export const CARD_SCREEN_STEP_INPUT = contractChange("card-screen-step-input");

/**
 * The step as a side reads it: a desktop or a home that reads a screen step
 * strictly but does not list `card-screen-step-input` refuses a step that
 * carries `input`, so it gets the step without it. A phone ignores the field.
 */
export function stepFor<Step extends Pick<ScreenStep, "input">>(
  step: Step,
  readsInput: boolean,
): Step {
  if (readsInput || step.input === undefined) return step;
  const { input: _input, ...rest } = step;
  return rest as Step;
}

/** A card for a home, with its step's `input` only when that home lists the change. */
export function stepForHome<Card extends { screenStep?: Pick<ScreenStep, "input"> | undefined }>(
  card: Card,
  homeChanges: readonly string[] | null,
): Card {
  if (!card.screenStep) return card;
  const step = stepFor(card.screenStep, listsChange(homeChanges, CARD_SCREEN_STEP_INPUT));
  return step === card.screenStep ? card : { ...card, screenStep: step };
}

/** A card search answer for a view, each row's step without `input` when that view does not read it. */
export function searchRowsFor(value: unknown, readsInput: boolean): unknown {
  if (readsInput || typeof value !== "object" || value === null || !("cards" in value))
    return value;
  const answer = value as { cards: unknown };
  if (!Array.isArray(answer.cards)) return value;
  return {
    ...answer,
    cards: answer.cards.map((row: { screenStep?: Pick<ScreenStep, "input"> }) =>
      row?.screenStep ? { ...row, screenStep: stepFor(row.screenStep, false) } : row,
    ),
  };
}
