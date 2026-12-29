/**
 * The window's own words in anon mode (docs/fork_anon-mode.md, "The window"):
 * every text the window draws, and the tooltip, label and placeholder of
 * each element, written as `mask` answers, as it is drawn. The masker edits
 * the text a node holds in place, which the window's components never read
 * back, and keeps what it replaced, so turning anon mode off puts every word
 * back as written. A mutation observer's answer runs before the next paint,
 * so a name is never drawn first and hidden after.
 *
 * What a person types is never changed: a text box, a select's value and
 * anything editable keep their words, so a message, a rename or a search
 * goes out as typed.
 */
export const ANON_ATTRIBUTES = ["title", "aria-label", "alt", "placeholder"] as const;
const KEPT = "script, style, textarea, noscript, template, [contenteditable]";

type Shown = { original: string; shown: string };

export function startWindowAnon(
  doc: Document,
  mask: (text: string) => string,
  onChange: (listener: () => void) => () => void,
): () => void {
  const texts = new WeakMap<Text, Shown>();
  const attributes = new WeakMap<Element, Map<string, Shown>>();
  const root = doc.documentElement;

  const kept = (element: Element | null): boolean =>
    !element ||
    element.closest(KEPT) !== null ||
    (element as HTMLElement).isContentEditable === true;

  const maskText = (node: Text) => {
    const was = texts.get(node);
    // The masker's own write coming back: what it replaced stays the original.
    if (was && node.data === was.shown) return;
    const original = node.data;
    const shown = mask(original);
    if (shown === original) {
      texts.delete(node);
      return;
    }
    texts.set(node, { original, shown });
    node.data = shown;
  };

  const maskAttribute = (element: Element, name: string) => {
    const value = element.getAttribute(name);
    const held = attributes.get(element);
    const was = held?.get(name);
    if (value === null) {
      held?.delete(name);
      return;
    }
    if (was && value === was.shown) return;
    const shown = mask(value);
    if (shown === value) {
      held?.delete(name);
      return;
    }
    const next = held ?? new Map<string, Shown>();
    next.set(name, { original: value, shown });
    attributes.set(element, next);
    element.setAttribute(name, shown);
  };

  const maskElement = (element: Element) => {
    for (const name of ANON_ATTRIBUTES)
      if (element.hasAttribute(name)) maskAttribute(element, name);
  };

  const each = (from: Node, text: (node: Text) => void, element: (node: Element) => void) => {
    if (from.nodeType === Node.TEXT_NODE) {
      if (!kept(from.parentElement)) text(from as Text);
      return;
    }
    if (from.nodeType !== Node.ELEMENT_NODE || kept(from as Element)) return;
    element(from as Element);
    const walk = doc.createTreeWalker(from, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (node) =>
        node.nodeType === Node.ELEMENT_NODE &&
        ((node as Element).matches(KEPT) || (node as HTMLElement).isContentEditable === true)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT,
    });
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      if (node.nodeType === Node.TEXT_NODE) text(node as Text);
      else element(node as Element);
    }
  };

  const restore = () => {
    each(
      root,
      (node) => {
        const was = texts.get(node);
        if (was && node.data === was.shown) node.data = was.original;
        texts.delete(node);
      },
      (element) => {
        const held = attributes.get(element);
        if (!held) return;
        for (const [name, was] of held)
          if (element.getAttribute(name) === was.shown) element.setAttribute(name, was.original);
        attributes.delete(element);
      },
    );
  };

  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "characterData") {
        if (!kept(record.target.parentElement)) maskText(record.target as Text);
      } else if (record.type === "attributes") {
        const element = record.target as Element;
        if (record.attributeName && !kept(element)) maskAttribute(element, record.attributeName);
      } else {
        for (const node of record.addedNodes)
          if (node.isConnected) each(node, maskText, maskElement);
      }
    }
    // What is queued now is this answer's own writes.
    observer.takeRecords();
  });

  const refresh = () => {
    restore();
    each(root, maskText, maskElement);
    observer.takeRecords();
  };

  refresh();
  observer.observe(root, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: [...ANON_ATTRIBUTES],
  });
  const stopHearing = onChange(refresh);
  return () => {
    stopHearing();
    observer.disconnect();
    restore();
  };
}
