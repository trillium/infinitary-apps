import { controllerOf, focusFrame } from "../plugins/frames/frameFocus";
import type { HatLine } from "./hatTargets";

/** What a card's page answers to an act on a word of its own read (`hats-act`). */
export type CardActResult = "done" | "moved" | "none" | "locked";

/**
 * Asks the page of a card or panel to act on characters `from` to `to` of one
 * of its lines, as the page read them: select them, scroll to them, press the
 * control around them or replace them. A page that answers no more, or one
 * read since, is "moved". The frame gets the window's focus first, since a
 * page's own focus and selection calls are refused while focus is elsewhere.
 */
export async function actOnCardLine(
  line: HatLine,
  ask: {
    act: "take" | "follow" | "edit" | "scroll";
    from: number;
    to: number;
    text?: string;
    block?: "start" | "center" | "end";
  },
): Promise<CardActResult> {
  const where = line.inFrame;
  const controller = where ? controllerOf(where.frame) : null;
  if (!where || !controller) return "moved";
  focusFrame(where.frame);
  const result = await controller.hatsAct({
    seq: where.seq,
    line: where.index,
    word: line.text.slice(ask.from, ask.to),
    ...ask,
  });
  return result ?? "moved";
}
