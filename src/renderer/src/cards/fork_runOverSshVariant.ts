import type { CardAction } from "@shared/cards";
import { TERMINAL_STEP_OP } from "@shared/terminalStep";

/**
 * Run over SSH on a step card, in a window joined from another computer
 * (docs/required-actions.md, "Run on a computer from any window"). Such a
 * window reads the step's own run button only while Run card commands from
 * any window is on; that button is the card's default, so Run over SSH steps
 * down beside it and the card keeps one primary button.
 */
export function runOverSshVariant(
  actions: readonly Pick<CardAction, "effect">[],
): "primary" | "secondary" {
  return actions.some(({ effect }) => effect?.kind === "host" && effect.op === TERMINAL_STEP_OP)
    ? "secondary"
    : "primary";
}
