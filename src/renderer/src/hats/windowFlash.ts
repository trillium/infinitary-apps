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

/** Shows a highlight until the next one with the same id replaces it. */
export function highlight(id: string, rects: readonly DOMRect[]): void {
  for (const old of document.querySelectorAll(
    `[data-cursorless-range="highlight:${CSS.escape(id)}"]`,
  ))
    old.remove();
  draw(rects, "highlight", `highlight:${id}`);
}
