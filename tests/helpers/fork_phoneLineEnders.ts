import { contractChange } from "@core/connection/contractChanges";
import type { Core } from "@core/index";
import { DEFAULT_LINE_ENDERS, type LineEnderSettings } from "@shared/lineEnders";
import { budgetTimer } from "./budgets";

/** The Line enders row's change, which a computer from before the row leaves out of its welcome. */
const LINE_ENDERS_SETTINGS = contractChange("line-enders-settings");
/** The read the phone asks again after the row's push, and of a welcome that lists the change. */
const ROW_READ = "inf:settings:line-enders:get";
/** The words the setting step changes the list to: none of the default ones, so a phone that kept those shows. */
const CHANGED_WORDS = ["over", "out"];

/**
 * The compose part's computer for its line ender steps (docs/composer.md, "Line enders", "On the phone"): its Line
 * enders row, saved through the computer's own channel as its Settings saves it, a welcome that leaves
 * `line-enders-settings` out, as a computer from before the row does, and the first mate note a reply is sent under.
 *
 * The phone shows nothing of the row itself, so a save and a welcome answer only once the phone has asked this
 * computer again: the step that types next then types into a box that follows the row as it now stands.
 * `connections` counts the times the phone came into reach, which the computer notes before it takes an ask of the
 * new connection.
 *
 * No control reads its request: the test home reads a request's text once, as the new cards' controls' JSON, on a
 * line that runs before this helper is asked, so other text is refused there and a later read answers nothing. A
 * control that saves the row carries the row it saves, and it and the welcome that lists the change answer the row
 * the computer then holds, which the step checks before it types.
 */
export function phoneLineEnderControls(
  core: Core,
  welcome: (without: readonly string[]) => Promise<void>,
  connections: () => number,
) {
  const row = () => core.services.settings.getLineEnders();
  let waiting: { meets: (channel: string) => boolean; heard: () => void }[] = [];
  /** The phone's next ask of this computer that `meets` holds for. */
  const nextAsk = (what: string, meets: (channel: string) => boolean) =>
    new Promise<void>((resolve, reject) => {
      const timer = budgetTimer(
        () => reject(new Error(`The phone never asked this computer ${what}`)),
        30_000,
      );
      waiting.push({
        meets,
        heard: () => {
          timer.cancel();
          resolve();
        },
      });
    });
  const save = async (next: LineEnderSettings) => {
    const read = nextAsk(
      "for its line enders after they were saved",
      (channel) => channel === ROW_READ,
    );
    await core.dispatch("inf:settings:line-enders:set", [next]);
    await read;
    return { row: row() };
  };
  /** The welcome again without `without`, answered at the phone's first ask on the connection it then makes. */
  const welcomed = async (without: readonly string[], what: string, only?: string) => {
    const before = connections();
    const ask = nextAsk(what, (channel) => connections() > before && (!only || channel === only));
    await welcome(without);
    await ask;
  };
  return {
    /** Every ask the phone makes of this computer passes here before it is answered. */
    heard(channel: string): void {
      const met = waiting.filter(({ meets }) => meets(channel));
      waiting = waiting.filter((each) => !met.includes(each));
      for (const each of met) each.heard();
    },
    async command(key: string): Promise<unknown> {
      switch (key) {
        case "POST line-enders-off":
          return save({ ...row(), enabled: false });
        case "POST line-enders-words":
          return save({ enabled: true, words: CHANGED_WORDS });
        case "POST line-enders-default":
          return save(DEFAULT_LINE_ENDERS);
        // The phone asks nothing about the row of this welcome; any ask on the new connection shows it has taken it.
        case "POST line-enders-older-home":
          await welcomed(
            [LINE_ENDERS_SETTINGS],
            "anything after a welcome without the line enders",
          );
          return { ok: true };
        case "POST line-enders-current-home":
          await welcomed([], "for its line enders after a welcome that lists them", ROW_READ);
          return { row: row() };
        // A note with an id of its own: the app never shows again a note the captain closed, and the journey has
        // closed conversation-mate-card's by then.
        case "POST line-ender-reply-card": {
          const title = "The tide table for Friday";
          core.services.supervisor.addFirstmateCard({
            id: "phone-line-ender-reply",
            title,
            body: "<p>High water at the north quay is at 6:40 AM on Friday.</p>",
            actions: [],
          });
          return { title };
        }
      }
      return undefined;
    },
  };
}
