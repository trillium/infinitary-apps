import {
  CLICK_HAT,
  CLICK_HAT_REFUSALS,
  type ClickHatValue,
  clickHatSchema,
} from "@shared/fork_bareHatClick";
import type { WindowRunResult } from "@shared/windowRun";
import { NOTHING_TO_FOLLOW } from "../hats/windowEditor";
import { bareHatView } from "./fork_bareHatState";

// i18n-exempt: Talon's own word for a command that ran
const DONE = "Done";

/** The engine's words for a hat no word wears (`DecoratedSymbolStage`); a hat that Talon heard but the window no longer draws. */
const NO_SUCH_HAT = /^Couldn't find mark /;

/**
 * A card's page takes focus before it says no control holds the word, and Talon
 * then types the key where focus is, so focus goes back to where it was.
 */
function giveFocusBack(was: Element | null): void {
  if (document.activeElement === was) return;
  if (was instanceof HTMLElement && was.isConnected && was !== document.body)
    was.focus({ preventScroll: true });
  else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

/**
 * Saying a hat alone (docs/talon-door.md, "Saying a hat alone"): presses the
 * control around the hat's word as `follow` does. When no control holds the
 * word, or no such hat is drawn, it answers `type` with the hat's character,
 * so Talon presses the key the words pressed before the rule existed.
 * `follow` runs the engine's command and answers as the door would.
 */
export async function answerClickHat(
  args: readonly unknown[],
  follow: (command: unknown) => Promise<WindowRunResult>,
): Promise<WindowRunResult> {
  const asked = clickHatSchema.safeParse(args[0]);
  if (!asked.success) return { ran: false, message: CLICK_HAT_REFUSALS.unreadable };
  if (!bareHatView().settings.enabled) return { ran: false, message: CLICK_HAT_REFUSALS.off };
  const { target } = asked.data;
  const focused = document.activeElement;
  const result = await follow({
    version: 1,
    action: { name: "followLink" },
    targets: [target],
    usePrePhraseSnapshot: true,
  });
  const done = (value: ClickHatValue): WindowRunResult => ({ ran: true, message: DONE, value });
  if (result.ran) return done({ pressed: true });
  if (result.message === NOTHING_TO_FOLLOW() || NO_SUCH_HAT.test(result.message)) {
    giveFocusBack(focused);
    return done({ type: target.mark.character });
  }
  return result;
}
