import { type ReadLine, type ReadMap, readBody } from "./readAloud";

/**
 * Reading a card aloud on Android (docs/android.md, "Reading a card aloud"): the card frame's side, bundled into the
 * Android app's `CardRead.generated.js`, which the card body starts in every frame as its document starts. It answers
 * in a frame and talks to its parent by message, the one way out of the opaque frame: the card's own frame talks to the
 * trusted page, which carries what it says to the app, and a frame inside a card's body talks only to that body. It
 * tells the parent it is there, returns the body's lines when asked and, while the phone is reading, tells which line a
 * tap landed in.
 *
 * Android has no content world, so it runs beside the body's own scripts, which can change only what is read aloud, words
 * the card's author wrote anyway, and which line a tap names.
 */
export type FrameRead = { hello: true } | { jump: number } | { seq: number; lines: ReadLine[] };

const INTERACTIVE = "a, button, input, select, textarea, label, [role=button]";

/** The line a tap names: the nearest line owner the tap landed in, or none for a tap on a control or outside every line. */
function lineAt(map: ReadMap, target: Element): number | undefined {
  if (target.closest(INTERACTIVE)) return undefined;
  for (let at: Element | null = target; at; at = at.parentElement) {
    const index = map.owners.indexOf(at);
    if (index >= 0) return index;
  }
  return undefined;
}

function install(win: Window): void {
  if (win === win.top) return;
  const page = win.parent;
  const post = (cardRead: FrameRead) => {
    try {
      page.postMessage({ cardRead }, "*");
    } catch {
      // A page already gone takes no message, and there is nobody left to tell.
    }
  };
  let current: ReadMap | undefined;
  let on = false;
  win.addEventListener("message", (event) => {
    if (event.source !== page) return;
    const data = event.data as { cardReadAsk?: unknown; cardReading?: unknown } | null;
    if (typeof data?.cardReadAsk === "number") {
      current = readBody(win.document.body ?? win.document.documentElement);
      post({ seq: data.cardReadAsk, lines: current.lines });
    } else if (typeof data?.cardReading === "boolean") on = data.cardReading;
  });
  // A tap while reading only names its line; it never stops the tap doing what it does without reading.
  win.document.addEventListener(
    "click",
    (event) => {
      if (!on || !current || !(event.target instanceof Element)) return;
      const line = lineAt(current, event.target);
      if (line !== undefined) post({ jump: line });
    },
    true,
  );
  const hello = () => post({ hello: true });
  if (win.document.readyState === "loading")
    win.document.addEventListener("DOMContentLoaded", hello);
  else hello();
}

install(window);
