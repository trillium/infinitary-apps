import { type RefObject, useLayoutEffect, useState } from "react";

/**
 * The footer groups whose buttons would break a label inside a word on one
 * row, by `data-card-footer-group` key. Those groups wrap whole buttons onto
 * more rows instead; every other group keeps one row, whose labels wrap
 * only at spaces.
 *
 * It reads each group as one row with every button shrunk to its share and
 * no break allowed inside a word: a button whose word is wider than its box
 * overflows it. The reading is the same whichever way the group is drawn,
 * so the footer never flips back and forth.
 */
export function useWholeWordGroups(card: RefObject<HTMLElement | null>, enabled: boolean) {
  const [wrapping, setWrapping] = useState<ReadonlySet<string>>(new Set());
  // Every render: a lift or a revised label changes what the groups hold.
  useLayoutEffect(() => {
    const section = card.current?.closest<HTMLElement>("[data-response-card]");
    if (!enabled || !section) {
      setWrapping((was) => (was.size === 0 ? was : new Set()));
      return;
    }
    const decide = () => {
      const next = new Set<string>();
      for (const group of section.querySelectorAll<HTMLElement>("[data-card-footer-group]"))
        if (breaksAWord(group)) next.add(group.dataset.cardFooterGroup ?? "");
      setWrapping((was) =>
        was.size === next.size && [...next].every((key) => was.has(key)) ? was : next,
      );
    };
    decide();
    const observer = new ResizeObserver(decide);
    observer.observe(section);
    return () => observer.disconnect();
  });
  return wrapping;
}

/** Whether a group's buttons, on one row and shrunk to fit, hold a word wider than their own box. */
function breaksAWord(group: HTMLElement): boolean {
  const buttons = [...group.querySelectorAll<HTMLElement>("button")];
  const pairs = [...group.querySelectorAll<HTMLElement>("[data-card-footer-pair]")];
  const kept = buttons.map((b) => [b.style.flexShrink, b.style.overflowWrap] as const);
  const { flexWrap } = group.style;
  const shown = pairs.map((p) => p.style.display);
  group.style.flexWrap = "nowrap";
  for (const pair of pairs) pair.style.display = "contents";
  for (const b of buttons) {
    b.style.flexShrink = "1";
    b.style.overflowWrap = "normal";
  }
  const breaks = buttons.some((b) => b.scrollWidth > b.clientWidth + 0.5);
  group.style.flexWrap = flexWrap;
  pairs.forEach((pair, i) => {
    pair.style.display = shown[i] ?? "";
  });
  buttons.forEach((b, i) => {
    b.style.flexShrink = kept[i]?.[0] ?? "";
    b.style.overflowWrap = kept[i]?.[1] ?? "";
  });
  return breaks;
}
