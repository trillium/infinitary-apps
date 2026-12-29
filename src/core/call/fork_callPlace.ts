import type { CardAction } from "@shared/cards";
import type { CoreActor } from "../dispatcher";

/**
 * Whether a call started from a paired computer's window (not a phone, whose
 * own `phone` place already leaves more to the home). `inf:call:start` is
 * answered before the dispatcher's `asAView` wrap, so the call's voice runs
 * under no view context and cannot ask `askedFromAView`; the place is typed
 * on the listener from the request's actor instead.
 */
export function pairedWindowCall(viewerIsPhone: boolean, actor: CoreActor | undefined): boolean {
  return !viewerIsPhone && actor?.kind === "captain" && !!actor.view;
}

/**
 * A Secrets decision is the one button a paired window's call leaves to the
 * first mate's computer: its store opens only on that computer's own screen
 * (`unlockRefusedHere`), so a voice press from elsewhere would say it pressed
 * while nothing ran. A paired window opens Settings and the task's browser
 * itself, so those stay with the voice.
 */
export function secretsDecisionLeftToHome(action: Pick<CardAction, "effect">): boolean {
  const effect = action.effect;
  return effect?.kind === "host" && effect.op === "secrets-decision";
}
