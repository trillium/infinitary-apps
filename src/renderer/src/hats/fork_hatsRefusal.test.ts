import { DEFAULT_CURSORLESS_ENGINE } from "@shared/cursorlessEngine";
import { DEFAULT_HATS } from "@shared/hats";
import * as m from "@shared/i18n/messages.generated";
import { afterEach, expect, it } from "vitest";
import { commandRefusal, type RefusalState } from "../app/commandRefusals";
import { applyCursorlessEngine } from "./cursorlessEngineState";
import { applyHats, resetHats } from "./hatsState";

afterEach(() => {
  resetHats();
  applyCursorlessEngine(DEFAULT_CURSORLESS_ENGINE);
});

/** The home screen with no card: what every window command is read against. */
const HOME = { view: "home", cards: [], records: [], firstRun: null } as unknown as RefusalState;

/**
 * Intent: FORK-910, the captain's line height for hats reached by keys and voice, and the captain's
 * January 2027 ask that the hats commands can turn Cursorless on "regardless of what the settings
 * say": they run while it is off, unless Hats commands turn Cursorless on is off, which says why.
 */
it.each(["hats.toggle", "hats.line-height"] as const)(
  "%s runs while Cursorless is off, and refuses in words only with its switch off",
  (id) => {
    const refusal = () => commandRefusal(id, HOME, { dialogOpen: false });
    applyHats({ ...DEFAULT_HATS, enabled: false });
    expect(refusal()).toBeNull();
    applyCursorlessEngine({ ...DEFAULT_CURSORLESS_ENGINE, hatsCommandsTurnOn: false });
    expect(refusal()).toBe(m.refuseCursorlessIsOff());
    applyHats({ ...DEFAULT_HATS, enabled: true });
    expect(refusal()).toBeNull();
  },
);
