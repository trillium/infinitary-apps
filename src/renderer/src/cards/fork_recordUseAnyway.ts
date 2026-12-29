import { anywayLabel, type UseAnywayOffer } from "@shared/fork_useAnyway";

/**
 * The record's Use anyway (docs/use-when.md, "Use anyway"), from the offer its
 * could-not-start notice carries: the button's words, naming the account and
 * the reset it is set aside until, and the press, which sets the pass and
 * starts the task as Try again does. Nothing when the notice carries none.
 */
export function recordUseAnyway(
  pass: UseAnywayOffer | undefined,
  taskId: string,
): { anyway?: { label: string; pass: () => Promise<unknown> } } {
  if (!pass) return {};
  return {
    anyway: {
      label: anywayLabel(pass.until),
      pass: () => window.infinitary.accounts.passAnyway(pass.account, taskId),
    },
  };
}
