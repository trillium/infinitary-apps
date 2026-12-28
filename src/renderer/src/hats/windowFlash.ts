import { FlashStyle } from "../cursorless/lib-common/index";

/** How long Cursorless's flash stays on a range, as its own default does. */
const FLASH_MS = 300;

/** The layer that holds the flashes and highlights; the hat scan skips it (`data-hats-overlay`). */
function layer(): HTMLElement {
  let found = document.querySelector<HTMLElement>("[data-cursorless-ranges]");
  if (!found) {
    found = document.createElement("div");
    found.setAttribute("data-hats-overlay", "");
    found.setAttribute("data-cursorless-ranges", "");
    found.setAttribute("aria-hidden", "true");
    found.style.position = "fixed";
    found.style.inset = "0";
    found.style.pointerEvents = "none";
    found.style.zIndex = "2147483000";
    document.body.append(found);
  }
  return found;
}

function draw(
  rects: readonly DOMRect[],
  style: FlashStyle | "highlight",
  group: string,
): HTMLElement[] {
  return rects
    .filter((rect) => rect.width > 0 && rect.height > 0)
    .map((rect) => {
      const box = document.createElement("div");
      box.setAttribute("data-cursorless-range", group);
      box.style.position = "absolute";
      box.style.left = `${rect.left}px`;
      box.style.top = `${rect.top}px`;
      box.style.width = `${rect.width}px`;
      box.style.height = `${rect.height}px`;
      box.style.borderRadius = "var(--radius-xs, 2px)";
      box.style.background =
        style === FlashStyle.pendingDelete ? "var(--danger-dim)" : "var(--accent-dim)";
      layer().append(box);
      return box;
    });
}

/** Shows a flash over the rectangles for a moment; the command does not wait for it. */
export function flash(rects: readonly DOMRect[], style: FlashStyle): void {
  const boxes = draw(rects, style, "flash");
  if (boxes.length) setTimeout(() => removeAll(boxes), FLASH_MS);
}

function removeAll(boxes: readonly HTMLElement[]): void {
  for (const box of boxes) box.remove();
}

type Held = { measure: () => DOMRect[]; boxes: HTMLElement[] };
const held = new Map<string, Held>();

/**
 * Shows a highlight until the next one with the same id and editor replaces it.
 * It is measured again with each scan of the window (`redrawHighlights`), so it
 * stays on its words as the page scrolls.
 */
export function highlight(id: string, editorId: string, measure: () => DOMRect[]): void {
  const key = `${editorId}\u0000${id}`;
  const old = held.get(key);
  if (old) removeAll(old.boxes);
  held.set(key, { measure, boxes: draw(measureSafely(measure), "highlight", "highlight") });
  followScrolling();
}

export function clearHighlight(id: string, editorId: string): void {
  const key = `${editorId}\u0000${id}`;
  const old = held.get(key);
  if (old) removeAll(old.boxes);
  held.delete(key);
}

/** A highlight that cannot be measured is drawn nowhere; it never stops the scan that draws it again. */
function measureSafely(measure: () => DOMRect[]): DOMRect[] {
  try {
    return measure();
  } catch {
    return [];
  }
}

/** Draws every highlight again where its words are now. */
export function redrawHighlights(): void {
  for (const one of held.values()) {
    removeAll(one.boxes);
    one.boxes = draw(measureSafely(one.measure), "highlight", "highlight");
  }
}

/** Scrolling moves words with no scan while hats are hidden, so a highlight follows it itself. */
let following = false;
function followScrolling(): void {
  if (following || typeof window === "undefined") return;
  following = true;
  window.addEventListener("scroll", redrawHighlights, { capture: true, passive: true });
}

export function forgetHighlights(): void {
  for (const one of held.values()) removeAll(one.boxes);
  held.clear();
}
