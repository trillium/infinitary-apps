import { CLICK_HAT_REFUSALS, type ClickHatValue, clickHatSchema } from "@shared/fork_bareHatClick";
import type { WindowRunResult } from "@shared/windowRun";
import type { CommandLatest } from "../cursorless/lib-common/types/command/command.types";
import { NOTHING_TO_FOLLOW } from "../hats/windowEditor";
import { giveBackFrom } from "../plugins/frames/frameFocus";
import { bareHatView } from "./fork_bareHatState";
import { caretInTextField } from "./fork_caretInTextField";

// i18n-exempt: Talon's own word for a command that ran
const DONE = "Done";

/** The engine's words for a hat no word wears (`DecoratedSymbolStage`); a hat that Talon heard but the window no longer draws. */
const NO_SUCH_HAT = /^Couldn't find mark /;

/**
 * Saying a hat alone (docs/talon-door.md, "Saying a hat alone"): presses the
 * control around the hat's word as `follow` does. When no control holds the
 * word, or no such hat is drawn, it answers `type` with the hat's character,
 * so Talon presses the key the words pressed before the rule existed.
 * `follow` runs the engine's command and answers as the door would.
 */
export async function answerClickHat(
  args: readonly unknown[],
  follow: (command: CommandLatest) => Promise<WindowRunResult>,
): Promise<WindowRunResult> {
  const asked = clickHatSchema.safeParse(args[0]);
  if (!asked.success) return { ran: false, message: CLICK_HAT_REFUSALS.unreadable };
  if (!bareHatView().settings.enabled) return { ran: false, message: CLICK_HAT_REFUSALS.off };
  const { target } = asked.data;
  const done = (value: ClickHatValue): WindowRunResult => ({ ran: true, message: DONE, value });
  const focused = document.activeElement;
  // The state file lags a focus change, so a hat said with the caret in a text field still types its key.
  if (caretInTextField(focused)) return done({ type: target.mark.character });
  const result = await follow({
    version: 7,
    spokenForm: "",
    usePrePhraseSnapshot: true,
    action: { name: "followLink", target },
  });
  if (result.ran) return done({ pressed: true });
  if (result.message === NOTHING_TO_FOLLOW() || NO_SUCH_HAT.test(result.message)) {
    // A card's page takes focus before it says no control holds the word; Talon types where focus is.
    const taken = document.activeElement;
    if (taken instanceof HTMLIFrameElement && taken !== focused)
      giveBackFrom(taken, focused instanceof HTMLElement ? focused : null);
    return done({ type: target.mark.character });
  }
  return result;
}
