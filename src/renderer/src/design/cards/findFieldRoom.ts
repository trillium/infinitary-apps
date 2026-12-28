import { type CSSProperties, type RefCallback, useLayoutEffect, useState } from "react";

/**
 * The room in px the find field asks for beside a card head's chips, or a
 * task record head's status pill, before it moves under them onto a line of
 * its own. Its icon, count and three buttons take about 164 px with a count
 * such as `1 of 2`, which leaves about 76 px for the words: a field asking
 * for less would sit beside a conversation's heading and pills at a phone's
 * width with no room to type, its buttons drawn over the corner's.
 */
export const FIND_FIELD_ROOM = 240;

/**
 * The boxes `line` lays out as its flex items, in order: an element drawn
 * `display: contents`, as the conversation's heading and pills are at a
 * phone's width, gives its children's places instead of its own.
 */
function flexItems(line: Element): HTMLElement[] {
  const items: HTMLElement[] = [];
  for (const child of line.children) {
    if (!(child instanceof HTMLElement)) continue;
    const display = getComputedStyle(child).display;
    if (display === "contents") items.push(...flexItems(child));
    else if (display !== "none") items.push(child);
  }
  return items;
}

/**
 * The inline px a find field on a line of its own reaches past its head's
 * line, under the corner's buttons, to the head's whole width; 0 while the
 * line leaves it FIND_FIELD_ROOM beside what stands before it.
 *
 * It is read from what stands before the field, never from where the field
 * itself landed, since reaching moves the field onto a line of its own and a
 * reading of that would keep it there after the line widens.
 */
function reachUnderCorner(field: HTMLElement, line: HTMLElement, head: HTMLElement): number {
  const width = line.clientWidth;
  if (width === 0) return 0;
  const lineBox = line.getBoundingClientRect();
  // A card on the stage may be drawn scaled; layout px are its unscaled ones.
  const scale = lineBox.width / width || 1;
  const rtl = getComputedStyle(line).direction === "rtl";
  let start = 0;
  const items = flexItems(line);
  const before = items[items.indexOf(field) - 1];
  if (before) {
    const box = before.getBoundingClientRect();
    start =
      (rtl ? lineBox.right - box.left : box.right - lineBox.left) / scale +
      (Number.parseFloat(getComputedStyle(before).marginInlineEnd) || 0) +
      (Number.parseFloat(getComputedStyle(line).columnGap) || 0);
  }
  if (width - start >= FIND_FIELD_ROOM) return 0;
  const style = getComputedStyle(head);
  const inner =
    head.clientWidth -
    (Number.parseFloat(style.paddingLeft) || 0) -
    (Number.parseFloat(style.paddingRight) || 0);
  return Math.max(0, inner - width);
}

/**
 * The ref and style for the span holding a card head's find field, whose
 * parent is the head's line and whose grandparent the head beside the corner.
 * Beside the chips the field asks for FIND_FIELD_ROOM; under them, on a line
 * of its own, it also takes the room under the corner's buttons, since the
 * card menu stays in the corner while Find is open and the line beside the
 * corner alone left the words about 36 px at a phone's width
 * (docs/web-view.md, "A phone's width").
 */
export function useFindFieldRoom(): { ref: RefCallback<HTMLElement>; style: CSSProperties } {
  const [field, setField] = useState<HTMLElement | null>(null);
  const [reach, setReach] = useState(0);
  const line = field?.parentElement ?? null;
  const head = line?.parentElement ?? null;

  useLayoutEffect(() => {
    if (!field || !line || !head) return;
    const measure = () => setReach(reachUnderCorner(field, line, head));
    const observer = new ResizeObserver(measure);
    observer.observe(line);
    observer.observe(head);
    for (const item of flexItems(line)) if (item !== field) observer.observe(item);
    return () => observer.disconnect();
  }, [field, line, head]);
  // A chip that changes its words with no change of size, or a chip added
  // beside the field, reaches it only through the head's own render.
  useLayoutEffect(() => {
    if (field && line && head) setReach(reachUnderCorner(field, line, head));
  });

  return {
    ref: setField,
    style:
      reach > 0
        ? { flex: `1 1 calc(100% + ${reach}px)`, marginInlineEnd: -reach }
        : { flex: `1 1 ${FIND_FIELD_ROOM}px` },
  };
}
