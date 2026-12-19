import { type ReadMap, readBody, shownWords } from "../../../src/shared/readAloud";

/**
 * The script the phone injects into every frame of a card's page, in a content world of its own
 * (`CardReadScript` in CardWebView.swift): it answers for the card's body frame only. It tells the phone it is there,
 * returns the body's lines when asked, lights the sentence the phone is saying and, while the phone is reading, tells
 * which line a tap landed in.
 */
type Reading = { current: ReadMap | undefined; on: boolean };
type Handler = { postMessage(message: unknown): void };
type Bridge = { messageHandlers?: { cardRead?: Handler } };
/** Where the lit words stand in the body's frame, in the frame's own pixels. */
type Lit = { top: number; height: number } | null;

const INTERACTIVE = "a, button, input, select, textarea, label, [role=button]";
const LIGHT = "inf-read";
const LIT = "data-inf-read-lit";
// Words are lit as `mark` is, with their own markup left as it is; a picture, a figure or a select, whose words are its
// label, is lit as Point at lights a part (frameAnnotationScript.ts).
const STYLE = `::highlight(${LIGHT}){background:var(--accent-dim)}[${LIT}]{background:var(--accent-dim)!important;border-radius:var(--radius-xs);box-shadow:0 0 0 3px var(--accent-dim),0 0 0 4px var(--line-2)}`;

function install(win: Window & { infRead?: unknown; webkit?: Bridge }): void {
  if (win === win.top) return;
  const handler = win.webkit?.messageHandlers?.cardRead;
  const doc = win.document;
  const state: Reading = { current: undefined, on: false };
  let style: HTMLStyleElement | undefined;

  function unlight(): void {
    CSS.highlights.delete(LIGHT);
    for (const element of Array.from(doc.querySelectorAll(`[${LIT}]`))) element.removeAttribute(LIT);
  }

  function light(line: number, from: number, to: number): Lit {
    unlight();
    const shown = shownWords(state.current?.spots[line] ?? [], from, to);
    if (!style) {
      style = doc.createElement("style");
      style.textContent = STYLE;
      doc.head.append(style);
    }
    const ranges: Range[] = [];
    for (const part of shown) {
      if (part instanceof Element) part.setAttribute(LIT, "");
      else ranges.push(part);
    }
    if (ranges.length) CSS.highlights.set(LIGHT, new Highlight(...ranges));
    // Words the body no longer draws, such as a section folded since, have no box.
    const boxes = shown.map((part) => part.getBoundingClientRect()).filter((box) => box.height > 0);
    if (!boxes.length) return null;
    const top = Math.min(...boxes.map((box) => box.top));
    return { top, height: Math.max(...boxes.map((box) => box.bottom)) - top };
  }

  win.infRead = {
    lines() {
      unlight();
      state.current = readBody(doc.body);
      return state.current.lines;
    },
    reading(on: boolean) { state.on = on; },
    light,
    unlight,
  };
  // A tap while reading only names its line; it never stops the tap doing what it does without reading.
  doc.addEventListener("click", (event) => {
    if (!state.on || !state.current || !(event.target instanceof Element)) return;
    if (event.target.closest(INTERACTIVE)) return;
    for (let at: Element | null = event.target; at; at = at.parentElement) {
      const index = state.current.owners.indexOf(at);
      if (index >= 0) { handler?.postMessage({ jump: index }); return; }
    }
  }, true);
  const hello = () => handler?.postMessage({ hello: true });
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", hello);
  else hello();
}

install(window);
