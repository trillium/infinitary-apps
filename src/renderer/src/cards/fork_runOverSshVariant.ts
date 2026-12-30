import type { CardAction } from "@shared/cards";
import { TERMINAL_STEP_OP } from "@shared/terminalStep";

/**
 * Run over SSH on a step card (docs/required-actions.md, "Run on a computer
 * from any window"): it steps down wherever the card also offers the step's
 * own run button, Run on a computer or Run in Terminal. That button is the
 * card's default, so the card keeps one primary button.
 */
export function runOverSshVariant(
  actions: readonly Pick<CardAction, "effect">[],
): "primary" | "secondary" {
  return actions.some(({ effect }) => effect?.kind === "host" && effect.op === TERMINAL_STEP_OP)
    ? "secondary"
    : "primary";
}
