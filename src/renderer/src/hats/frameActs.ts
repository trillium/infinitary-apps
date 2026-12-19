import { controllerOf, focusFrame } from "../plugins/frames/frameFocus";
import { type HatLine, shownBox } from "./hatTargets";

/** What a card's page answers to an act on a word of its own read (`hats-act`). */
export type CardActResult = "done" | "moved" | "none" | "locked";

/** The characters beside a place between two characters of a line, which the page checks a caret or an insertion against. */
function beside(text: string, at: number): string {
  return text.slice(Math.max(0, at - 1), Math.min(text.length, at + 1));
}

/**
 * Asks the page of a card or panel to act on characters `from` to `to` of one
 * of its lines, as the page read them: select them, scroll to them, press the
 * control around them, replace them, or with no characters between, put a text
 * box's caret there or insert there. A page that answers no more, or one read
 * since, is "moved". The frame gets the window's focus first, since a page's
 * own focus and selection calls are refused while focus is elsewhere; a scroll
 * needs none and leaves focus where it is.
 */
export async function actOnCardLine(
  line: HatLine,
  ask: {
    act: "take" | "follow" | "edit" | "scroll" | "caret";
    from: number;
    to: number;
    text?: string;
    block?: "start" | "center" | "end";
  },
): Promise<CardActResult> {
  const where = line.inFrame;
  const controller = where ? controllerOf(where.frame) : null;
  if (!where || !controller) return "moved";
  if (ask.act !== "scroll") focusFrame(where.frame);
  const result = await controller.hatsAct({
    seq: where.seq,
    line: where.index,
    word: ask.from === ask.to ? beside(line.text, ask.from) : line.text.slice(ask.from, ask.to),
    ...ask,
  });
  return result ?? "moved";
}

/** Where characters `from` to `to` of a card's line are drawn, in the window's pixels; none when the page cannot say. */
export async function measureCardLine(line: HatLine, from: number, to: number): Promise<DOMRect[]> {
  const where = line.inFrame;
  const controller = where ? controllerOf(where.frame) : null;
  if (!where || !controller || to <= from) return [];
  const boxes = (await controller.hatsMeasure(where.seq, [[where.index, from, to]]))?.[0] ?? [];
  const frame = where.frame.getBoundingClientRect();
  // A rectangle from the page is only a claim: it is drawn only where the frame shows.
  const shown = shownBox(where.frame);
  if (!shown) return [];
  return boxes
    .map(
      ([x, y, width, height]) =>
        new DOMRect(
          frame.left + x * where.scale,
          frame.top + y * where.scale,
          width * where.scale,
          height * where.scale,
        ),
    )
    .filter(
      (rect) =>
        rect.right > shown.left &&
        rect.left < shown.right &&
        rect.bottom > shown.top &&
        rect.top < shown.bottom,
    );
}
