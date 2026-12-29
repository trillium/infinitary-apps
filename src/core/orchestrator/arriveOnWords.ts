import { randomUUID } from "node:crypto";
import type { ActionLine, ActionName, HandoverOffer } from "@shared/actions";
import type { FmEvent } from "@shared/events";
import { type WordsPassed, wordsScreenName } from "@shared/wordsAuthority";
import { LOCAL_CLIENT } from "../connection/connection";
import { onWordsLine } from "../dispatcher/changedValue";
import type { TaskService } from "../tasks/taskService";
import type { OpenWindow } from "../windowRunChannels";

/**
 * The card's own arrival, run on the captain's words in the one window they
 * spoke from. A phone and words that keep no screen (a command, a program, a
 * cited card) open this computer's window, and the answer says so. A window
 * that was there but never answered may have opened it, so that answer files
 * no card. The act is one operation like any other on their words.
 */
export async function arriveOnWords(
  host: WordsActHost & { openWindow?: OpenWindow },
  target: NonNullable<ActionLine["handover"]>,
  offer: HandoverOffer,
  facts: { action: ActionName; words: WordsPassed },
): Promise<
  | { opened: true; device: string; note?: string }
  | { opened: false; message: string; unknown?: true }
> {
  const place = facts.words.place;
  // i18n-exempt: names this computer in a line served to the first mate and Activity
  const device = spokenFrom(place, "this computer");
  const result = await host.openWindow?.(device, { kind: "open", target, ...offer.arrival });
  if (!result?.ran)
    return {
      opened: false,
      // i18n-exempt: an answer served to the first mate's tool, never shown
      message: result?.message ?? "No window is connected.",
      ...(result?.unsure ? { unknown: true } : {}),
    };
  // i18n-exempt: activity trail words beside its sibling lines
  fileOnWords(host, facts, `opened ${offer.title} on ${device.name}`);
  // i18n-exempt: an answer served to the first mate's tool, never shown
  const note = place?.phone
    ? `a phone opens nothing itself, so this computer's window did; they spoke from ${place.name}`
    : place
      ? undefined
      : "the record keeps no screen for those words, so this computer's";
  return { opened: true, device: device.name, ...(note ? { note } : {}) };
}

/** The device whose window the words came from, else this computer, called `ownName`. */
export function spokenFrom(
  place: WordsPassed["place"],
  ownName: string,
): { deviceId: string; name: string } {
  if (place?.deviceId) return { deviceId: place.deviceId, name: place.name };
  return { deviceId: LOCAL_CLIENT, name: ownName };
}

/** Where an act the captain's words opened is filed, and who counts it for their message. */
export type WordsActHost = {
  tasks: Pick<TaskService, "capture">;
  broadcast: (event: FmEvent) => void;
  /**
   * The act's operation, counted for the message the way a catalog change
   * the first mate made is (`actionTrail.ts`): an act that took effect on
   * their words is never read as nothing done after them.
   */
  recorded: (operationId: string, action: ActionName) => void;
};

/** Files one act the captain's words opened: its operation, its Activity line and its count for the message. */
export function fileOnWords(
  host: WordsActHost,
  facts: { action: ActionName; words: WordsPassed },
  done: string,
): void {
  const screen = wordsScreenName(facts.words.screen, facts.words.place);
  const line = onWordsLine({ words: facts.words.words, screen, done });
  const row = host.tasks.capture.fileOperation({
    id: randomUUID().slice(0, 8),
    title: line,
    outcome: line,
    tool: "app_change",
    actor: "firstmate",
    data: {
      onWords: {
        words: facts.words.words,
        from: facts.words.from,
        ...(facts.words.askId ? { askId: facts.words.askId } : {}),
        screen,
        action: facts.action,
        reverse: null,
      },
    },
  });
  // Activity lists the line the app broadcasts; the operation alone is only the record.
  host.broadcast({ type: "personalized", text: line, actor: "firstmate" });
  host.recorded(row.id, facts.action);
}
