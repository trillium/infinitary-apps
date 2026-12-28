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
 * own focus and selection calls are refused while focus is elsewhere; a scroll or a fold
 * needs none and leaves focus where it is.
 */
export async function actOnCardLine(
  line: HatLine,
  ask: {
    act: "take" | "follow" | "edit" | "scroll" | "caret" | "fold";
    from: number;
    to: number;
    text?: string;
    block?: "start" | "center" | "end";
    /** `fold` opens or closes the section around the word; absent, it toggles. */
    open?: boolean;
    /** A take that runs on to character `to` of a later line of the same read. */
    end?: { line: HatLine; to: number };
  },
): Promise<CardActResult> {
  const where = line.inFrame;
  const controller = where ? controllerOf(where.frame) : null;
  if (!where || !controller) return "moved";
  if (ask.act !== "scroll" && ask.act !== "fold") focusFrame(where.frame);
  const { end, ...rest } = ask;
  const endsIn = end?.line.inFrame;
  // A span ends on a line of the page read it started on, or the page cannot tell where it runs.
  if (end && (endsIn?.frame !== where.frame || endsIn.seq !== where.seq)) return "moved";
  const result = await controller.hatsAct({
    seq: where.seq,
    line: where.index,
    word: ask.from === ask.to ? beside(line.text, ask.from) : line.text.slice(ask.from, ask.to),
    ...rest,
    ...(end && endsIn
      ? { lineEnd: endsIn.index, endTo: end.to, endWord: end.line.text.slice(0, end.to) }
      : {}),
  });
  return result ?? "moved";
}

/** Rectangles a card's page measured, in the page's own pixels, with the frame and read they belong to. */
export type CardBoxes = {
  frame: HTMLIFrameElement;
  scale: number;
  seq: number;
  boxes: [number, number, number, number][];
};

/** Asks a card's page where characters `from` to `to` of one of its lines are drawn; none when it cannot say. */
export async function measureCardLine(
  line: HatLine,
  from: number,
  to: number,
): Promise<CardBoxes | null> {
  const where = line.inFrame;
  const controller = where ? controllerOf(where.frame) : null;
  if (!where || !controller || to <= from) return null;
  const boxes = (await controller.hatsMeasure(where.seq, [[where.index, from, to]]))?.[0] ?? [];
  return boxes.length ? { frame: where.frame, scale: where.scale, seq: where.seq, boxes } : null;
}

/**
 * Where card words the page has just measured are drawn now, in the window's
 * pixels, whether or not that part of the frame shows: from the frame's
 * position at this moment. A read the page has replaced since still serves,
 * since the page measured its words just now; rectangles kept to draw over
 * are `cardRectsNow`'s.
 */
export function cardRectsInWindow(held: CardBoxes): DOMRect[] {
  if (!held.frame.isConnected) return [];
  const frame = held.frame.getBoundingClientRect();
  return held.boxes.map(
    ([x, y, width, height]) =>
      new DOMRect(
        frame.left + x * held.scale,
        frame.top + y * held.scale,
        width * held.scale,
        height * held.scale,
      ),
  );
}

/**
 * Where measured card words are drawn now and show in the window
 * (`cardRectsInWindow`), only while the page has not read again: a flash or
 * highlight keeps them while it is drawn, and a read that follows a scroll or
 * change means other words may sit there.
 */
export function cardRectsNow(held: CardBoxes): DOMRect[] {
  const controller = controllerOf(held.frame);
  const shown = held.frame.isConnected ? shownBox(held.frame) : null;
  if (!controller || controller.hatsReadSeq() !== held.seq || !shown) return [];
  return cardRectsInWindow(held).filter(
    (rect) =>
      rect.right > shown.left &&
      rect.left < shown.right &&
      rect.bottom > shown.top &&
      rect.top < shown.bottom,
  );
}
