import { contractChange } from "@core/connection/contractChanges";
import type { Core } from "@core/index";
import { seedTask } from "@core/tasks/seedTask";
import type { HatsSettings } from "@shared/hats";
import { clearPhoneCards } from "./phoneCrewCards";

/** The hats part's card: words to put hats over and a choice that hat mode's follow presses. */
const HATS_CARD = "phone-hats";
/** The choice follow presses: its label is one word, so the word's hat names the button alone. */
export const HATS_CARD_CHOICE = { id: "chart", label: "Chart" } as const;
/** The words the card body's own Recheck button puts at the start of the message box. */
const HATS_CARD_DRAFT = "Recheck the buoy";
/** The Cursorless row's change, which a computer from before the row leaves out of its welcome. */
const HATS_SETTINGS = contractChange("hats-settings");
/** The Word separators row's change, which a computer that has the Cursorless row may still lack. */
const CURSORLESS_ENGINE_SETTINGS = contractChange("cursorless-engine-settings");

/**
 * Cursorless starts on in every home, and the phone draws hats over what it shows while it is on; every part but the
 * hats part saves the row off as its computer starts, so it reads its screens with none, as the desktop's journeys do
 * (tests/e2e/hatsOff.ts).
 */
export function saveHatsOff(core: Core): void {
  core.services.settings.setHats({ ...core.services.settings.getHats(), enabled: false });
}

/**
 * The hats part's computer (docs/hats.md, "On the iPhone"): its Cursorless row, read and saved through the computer's
 * own channel as its Settings saves it, its word separators the same way, a card with a choice, a Tasks list longer
 * than one screen, and a welcome that leaves `hats-settings` or `cursorless-engine-settings` out, as a computer from
 * before that row does. Every other part's computer saves the row off as
 * it starts, so no other journey reads its screens under hats.
 */
export function phoneHatsControls(
  core: Core,
  until: (predicate: () => boolean) => Promise<void>,
  welcome: (without: readonly string[]) => Promise<void>,
) {
  const row = () => core.services.settings.getHats();
  const save = (next: HatsSettings) => core.dispatch("inf:settings:hats:set", [next]);
  // The first mate's card gets an id of its own from the one asked for, which a closed card is read by.
  let card = HATS_CARD;
  return {
    async command(key: string): Promise<unknown> {
      switch (key) {
        case "GET hats-state":
          return { row: row(), separators: core.services.settings.getCursorlessEngine() };
        case "GET hats-chosen": {
          // The phone takes a pressed card off Home before this computer closes it with the choice.
          const past = () => core.services.supervisor.cards.past(card);
          await until(() => past() !== undefined);
          return { chosen: past()?.ending.actionId ?? null };
        }
        case "POST hats-on":
        case "POST hats-off":
          await save({ ...row(), enabled: key === "POST hats-on" });
          return { row: row() };
        case "POST hats-separators-hyphen":
          return await core.dispatch("inf:settings:cursorless-engine:set", [
            { wordSeparators: ["_", "-"] },
          ]);
        case "POST hats-before-separators-home":
          await welcome([CURSORLESS_ENGINE_SETTINGS]);
          return { ok: true };
        case "POST hats-card": {
          await clearPhoneCards(core);
          card = core.services.supervisor.addFirstmateCard({
            id: HATS_CARD,
            title: "The harbour chart",
            // The body's own button puts a draft in the message box, which follow presses through the card's page.
            body: `<p>The north buoy moved twenty metres east.</p><p><button data-inf-draft="${HATS_CARD_DRAFT}">Recheck</button></p>`,
            actions: [HATS_CARD_CHOICE, { id: "later", label: "Ask me later" }],
          });
          core.services.supervisor.cards.closeOut({ kind: "firstmate" }, "turn-end");
          core.services.supervisor.cards.flushBroadcast();
          return { id: card, choice: HATS_CARD_CHOICE.label, draft: HATS_CARD_DRAFT };
        }
        case "POST hats-tasks": {
          // Two screens of titles that each end in their own word, so a scroll brings words into frame that the first
          // reading never saw. They are working tasks, whose group shows its rows; a queued task waiting to be asked
          // for lists under Backlog, which starts folded.
          const words = [
            "anchor",
            "beacon",
            "compass",
            "dinghy",
            "estuary",
            "fathom",
            "galley",
            "hawser",
            "inlet",
            "jetty",
            "keel",
            "lantern",
            "mooring",
            "nautical",
            "offshore",
            "pier",
            "quay",
            "rudder",
            "sextant",
            "tide",
            "undertow",
            "voyage",
            "wharf",
            "yardarm",
            "zephyr",
            "bosun",
            "capstan",
            "dock",
            "ebb",
            "flotilla",
          ];
          for (const [index, word] of words.entries())
            seedTask(core.services.tasks, {
              id: `hats-${index}`,
              title: `Check the ${word}`,
              status: "running",
            });
          return { titles: words.map((word) => `Check the ${word}`) };
        }
        case "POST hats-older-home":
        case "POST hats-current-home":
          await welcome(key === "POST hats-current-home" ? [] : [HATS_SETTINGS]);
          return { ok: true };
      }
      return undefined;
    },
  };
}
