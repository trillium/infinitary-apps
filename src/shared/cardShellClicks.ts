import type { CardAction } from "./cards.ts";

/** A stored offer must still work on an older window, which recognizes only `fromHome`. */
export function needsOwnSettings(
  effect: CardAction["effect"],
  support: { move: boolean; secrets: boolean },
): boolean {
  if (effect?.kind !== "open" || !effect.fromHome) return false;
  if (effect.target === "devices") return !support.move;
  if (effect.section === "secrets") return !support.secrets;
  return true;
}

/**
 * Whether a click on this action opens a Settings section of the Mac where
 * Firstmate lives: an open effect on any section, or the host's
 * restore-account op, which the core answers with Subscriptions. A task's
 * browser is not Settings. An app controlling a first mate on an older
 * version sends no such click, since that first mate cannot answer it
 * (docs/view.md, "A first mate on an older version").
 */
export function opensSettings(action: Pick<CardAction, "effect">): boolean {
  const effect = action.effect;
  if (effect?.kind === "open") return effect.target !== "browser";
  return effect?.kind === "host" && effect.op === "restore-account";
}

/**
 * Whether a click on this action hands a task's browser to the captain, to
 * take control of its page on the Mac where Firstmate lives: a request
 * card's open-browser action (docs/task-browser.md, "Asking for help"). The
 * host's saved sign-in is not one, since it needs no one at the page. An
 * app controlling that Mac from another shows no task's page, so it sends
 * no such click (docs/view.md).
 */
export function takesTaskBrowser(action: Pick<CardAction, "effect">): boolean {
  const effect = action.effect;
  return effect?.kind === "open" && effect.target === "browser" && !effect.savedSignIn;
}

/**
 * The host's own ops whose answer opens Subscriptions or Devices in the window
 * that sent the click (`runHostOp` in `src/core/orchestrator/hostOps.ts`).
 */
const OPENS_HERE_OPS: ReadonlySet<string> = new Set([
  "restore-account",
  "use-saved-reset",
  "use-saved-resets",
  "mint-setup-token",
  "update-computer",
]);

/**
 * Whether the window waits for this footer click's answer before its card
 * leaves (docs/card-threads.md, "A choice leaves at once"): a click that opens
 * Settings, Subscriptions, Devices, a task's browser or a folder picker in this
 * window waits, so the card and what it opens change together. Every other
 * choice leaves at once and its answer comes back while the next card is up.
 */
export function waitsForAnswer(action: Pick<CardAction, "effect">): boolean {
  const effect = action.effect;
  if (effect?.kind === "open") return true;
  return effect?.kind === "host" && OPENS_HERE_OPS.has(effect.op);
}
