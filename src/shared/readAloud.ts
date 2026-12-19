/**
 * The lines a card's drawn body reads aloud, in drawn order, and the line a tap names (docs/ios.md, docs/android.md and
 * docs/card-authoring.md, "Reading a card aloud"). Every app reads a body's lines with `readBody` in the body's frame:
 * the iPhone in a content world of its own (`CardRead.generated.js`), Android beside the body's scripts
 * (`readAloudFrame.ts`), the Mac inside the frame bridge's closure (`frameRead.generated.ts`); the iPhone and the Mac
 * name a tap's line with `lineAt`. It returns plain facts: the words of each line and whether its option is recommended.
 * Each app words "recommended" and adds the title and the choices itself, so no language is written here.
 */
export type ReadLine = { text: string; recommended?: true };

/** Where one character of a line shows: the text node that holds it and its place there, or the element it names. */
type Spot = { node: Node; offset: number };
/** Words as the body holds them, and the node they come from. A break between words comes from none. */
type Run = { text: string; node?: Node };
/** Words as they are said, with the spot of each UTF-16 unit, so a part of them can be lit where it shows. */
type Said = { text: string; spots: (Spot | undefined)[] };

/**
 * What a tap on the body names: the line it belongs to, found from the element the tap landed in. `spots` holds, for
 * each line, where each of its UTF-16 units shows.
 */
export type ReadMap = { lines: ReadLine[]; owners: Element[]; spots: Said["spots"][] };

const INLINE = new Set([
  "a",
  "abbr",
  "b",
  "bdi",
  "bdo",
  "cite",
  "code",
  "data",
  "del",
  "dfn",
  "em",
  "i",
  "ins",
  "kbd",
  "mark",
  "q",
  "s",
  "samp",
  "small",
  "span",
  "strong",
  "sub",
  "sup",
  "time",
  "u",
  "var",
  "wbr",
  "br",
  "label",
]);
const SKIPPED = new Set([
  "script",
  "style",
  "template",
  "noscript",
  "svg",
  "canvas",
  "button",
  "input",
  "select",
  "textarea",
  "option",
  "datalist",
  "audio",
  "video",
  "iframe",
  "object",
  "embed",
  "head",
  "meta",
  "link",
  "title",
]);
const BLOCK_TEXT = new Set([
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
  "pre",
  "dt",
  "dd",
  "li",
  "figcaption",
  "summary",
  "legend",
]);
const OPTION_INPUTS = "input[type=radio], input[type=checkbox]";

/** The runs as one line: each stretch of spaces and breaks is one space, with none at the ends. */
function say(runs: readonly Run[]): Said {
  const said: Said = { text: "", spots: [] };
  let gap: { spot: Spot | undefined } | undefined;
  for (const { text, node } of runs) {
    for (let offset = 0; offset < text.length; offset++) {
      const spot = node && { node, offset };
      if (/\s/.test(text.charAt(offset))) {
        gap ??= { spot };
        continue;
      }
      if (gap && said.text) {
        said.text += " ";
        said.spots.push(gap.spot);
      }
      gap = undefined;
      said.text += text.charAt(offset);
      said.spots.push(spot);
    }
  }
  return said;
}

const named = (element: Element, attribute: string): Run[] => [
  { text: element.getAttribute(attribute) ?? "", node: element },
];

function hidden(element: Element): boolean {
  if (element.hasAttribute("hidden") || element.getAttribute("aria-hidden") === "true") return true;
  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  return style?.display === "none" || style?.visibility === "hidden";
}

/** The words an inline run holds: its text nodes and inline elements, never a drawing's labels or a control's. */
function words(node: Node): Run[] {
  if (node.nodeType === 3) return [{ text: node.textContent ?? "", node }];
  if (!(node instanceof Element) || hidden(node)) return [];
  const name = node.localName;
  if (SKIPPED.has(name)) return [];
  if (name === "br") return [{ text: " " }];
  if (name === "img") return named(node, "alt");
  return Array.from(node.childNodes).flatMap(words);
}

function hasBlock(element: Element): boolean {
  return Array.from(element.children).some((child) => {
    const name = child.localName;
    if (SKIPPED.has(name) || hidden(child)) return false;
    return !INLINE.has(name) && name !== "img";
  });
}

/** An option's label: the label that wraps its input, or the one that names it, or the option's own text. */
function optionWords(input: Element): Run[] {
  const own = input.closest("label");
  if (own) return words(own);
  const id = input.getAttribute("id");
  const label = id ? input.ownerDocument.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
  return label ? words(label) : named(input, "aria-label");
}

export function readBody(root: Element): ReadMap {
  const lines: ReadLine[] = [];
  const owners: Element[] = [];
  const spots: ReadMap["spots"] = [];
  const add = (said: Said, owner: Element, extra: Partial<ReadLine> = {}) => {
    if (!said.text) return;
    lines.push({ text: said.text, ...extra });
    owners.push(owner);
    spots.push(said.spots);
  };
  const read = (runs: readonly Run[], owner: Element, extra?: Partial<ReadLine>) =>
    add(say(runs), owner, extra);

  function walk(element: Element): void {
    if (element.localName === "select") {
      choose(element);
      return;
    }
    if (
      hidden(element) ||
      SKIPPED.has(element.localName) ||
      element.hasAttribute("data-inf-revision-offer")
    )
      return;
    const name = element.localName;
    if (name === "figure") figure(element);
    else if (name === "details") details(element);
    else if (name === "fieldset") fieldset(element);
    else if (name === "table") table(element);
    else if (name === "img") read(named(element, "alt"), element);
    else if (BLOCK_TEXT.has(name) && !hasBlock(element)) {
      read(words(element), element);
      chooseWithin(element);
    } else if (name === "label" && element.querySelector(OPTION_INPUTS) === null) {
      read(words(element), element);
      chooseWithin(element);
    } else run(element);
  }

  /** A container's children in order: each block child its own lines, the inline text between them one line. */
  function run(element: Element): void {
    let pending: Run[] = [];
    const flush = () => {
      read(pending, element);
      pending = [];
    };
    for (const child of Array.from(element.childNodes)) {
      if (child instanceof Element && !INLINE.has(child.localName) && child.localName !== "img") {
        flush();
        walk(child);
      } else if (child instanceof Element && child.localName === "img") {
        flush();
        walk(child);
      } else {
        pending.push(...words(child));
        // A select inside inline text (a label wrapping one) is read after the words that name it.
        if (child instanceof Element && !hidden(child)) {
          if (child.querySelector("select")) {
            flush();
            chooseWithin(child);
          }
        }
      }
    }
    flush();
  }

  /** A figure's label, then what it holds apart from the drawing, then its caption. */
  function figure(element: Element): void {
    read(named(element, "aria-label"), element);
    for (const child of Array.from(element.children)) {
      if (child.localName === "figcaption") continue;
      walk(child);
    }
    const caption = element.querySelector(":scope > figcaption");
    if (caption && !hidden(caption)) read(words(caption), caption);
  }

  /**
   * A folded section is named only; an open one is read through. The fold the card draws under a tradeoff chart holds
   * the table the chart shows, the only words of it, so it is read as an open section would be, its name left out.
   */
  function details(element: Element): void {
    const summary = element.querySelector(":scope > summary");
    if (element.hasAttribute("data-inf-tradeoff-table")) {
      for (const child of Array.from(element.children)) if (child !== summary) walk(child);
      return;
    }
    if (summary) read(words(summary), summary);
    if (!element.hasAttribute("open")) return;
    for (const child of Array.from(element.children)) if (child !== summary) walk(child);
  }

  /** A question: its legend, then each option's label in order, recommended ones marked, and what else it holds. */
  function fieldset(element: Element): void {
    for (const child of Array.from(element.children)) {
      if (child.localName === "legend") read(words(child), child);
      else if (
        child.matches(OPTION_INPUTS) ||
        child.localName === "label" ||
        child.querySelector(OPTION_INPUTS)
      )
        options(child);
      else walk(child);
    }
  }

  function options(box: Element): void {
    const inputs = box.matches(OPTION_INPUTS)
      ? [box]
      : Array.from(box.querySelectorAll(OPTION_INPUTS));
    for (const input of inputs) {
      if (hidden(input.closest("label") ?? input)) continue;
      const label = input.closest("label");
      const marked =
        input.hasAttribute("data-inf-recommended") || label?.hasAttribute("data-inf-recommended");
      read(optionWords(input), label ?? input, marked ? { recommended: true } : {});
    }
    chooseWithin(box);
  }

  function chooseWithin(element: Element): void {
    for (const select of Array.from(element.querySelectorAll("select"))) choose(select);
  }

  /** A select's options, unless the select or anything around it is hidden. */
  function choose(select: Element): void {
    for (let up: Element | null = select; up; up = up.parentElement) if (hidden(up)) return;
    for (const option of Array.from(select.querySelectorAll("option"))) {
      if (option.getAttribute("value") === "" || hidden(option)) continue;
      // A closed select shows none of its options where they stand, so the select itself is what is lit.
      read(
        [{ text: option.textContent ?? "", node: select }],
        option,
        option.hasAttribute("data-inf-recommended") ? { recommended: true } : {},
      );
    }
  }

  /** A table row by row: each row's cells in order, as one line. */
  function table(element: Element): void {
    for (const row of Array.from(element.querySelectorAll("tr"))) {
      if (hidden(row)) continue;
      const line: Said = { text: "", spots: [] };
      for (const cell of Array.from(row.children)) {
        const said = say(words(cell));
        if (!said.text) continue;
        if (line.text) {
          line.text += ", ";
          line.spots.push(undefined, undefined);
        }
        line.text += said.text;
        line.spots.push(...said.spots);
      }
      add(line, row);
    }
  }

  run(root);
  return { lines, owners, spots };
}

/**
 * Words the body keeps out of view show as something else: a charted option, and its row in the folded table, as the
 * option's mark on the tradeoff chart; that table's headings as the whole chart; and words folded away since the reading
 * began as their section's name. Undefined for words that show where they stand.
 */
function standIn(node: Node): Element | undefined {
  const at = node instanceof Element ? node : node.parentElement;
  if (!at) return undefined;
  const option = at.closest("label[data-inf-tradeoff-charted]");
  const fold = at.closest("details:not([open])");
  if (option || fold?.hasAttribute("data-inf-tradeoff-table")) {
    const value =
      option?.querySelector("input")?.value ??
      at.closest("[data-inf-option]")?.getAttribute("data-inf-option");
    const scope = at.closest("fieldset") ?? at.ownerDocument;
    return (
      Array.from(scope.querySelectorAll("[data-inf-tradeoff-pick]")).find(
        (mark) => mark.getAttribute("data-inf-tradeoff-pick") === value,
      ) ??
      scope.querySelector("[data-inf-tradeoff-chart]") ??
      undefined
    );
  }
  const name = fold?.querySelector(":scope > summary");
  return name && !name.contains(at) ? name : undefined;
}

/**
 * Where a stretch of a line shows, `from` up to `to` in UTF-16 units of the line: a range for each text node its words
 * stand in, and each element they name or stand for. What is no longer in the body, or no longer holds those words, is
 * left out; the phone adds words of its own after some lines, so a stretch may run past the line's end.
 */
export function shownWords(spots: Said["spots"], from: number, to: number): (Range | Element)[] {
  const shown = new Set<Range | Element>();
  let first: Spot | undefined;
  let last: Spot | undefined;
  const close = () => {
    if (!first || !last || !first.node.isConnected) return;
    const instead = standIn(first.node);
    if (instead) shown.add(instead);
    else if (first.node instanceof Element) shown.add(first.node);
    else if (last.offset < (first.node.textContent ?? "").length) {
      const range = document.createRange();
      range.setStart(first.node, first.offset);
      range.setEnd(last.node, last.offset + 1);
      shown.add(range);
    }
  };
  for (const spot of spots.slice(from, to)) {
    if (!spot) continue;
    if (first?.node !== spot.node) {
      close();
      first = spot;
    }
    last = spot;
  }
  close();
  return Array.from(shown);
}

/** What a tap leaves to itself: a control does what it does, and only a tap on a line's own words names that line. */
const CONTROLS = "a, button, input, select, textarea, label, [role=button]";

/** The line of `map` a tap on `target` names, or -1: the nearest owner around it, unless it landed in a control. */
export function lineAt(map: ReadMap, target: Element): number {
  if (target.closest(CONTROLS)) return -1;
  for (let at: Element | null = target; at; at = at.parentElement) {
    const index = map.owners.indexOf(at);
    if (index >= 0) return index;
  }
  return -1;
}
