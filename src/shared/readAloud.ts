/**
 * The lines a card's drawn body reads aloud, in drawn order, and the line a tap names (docs/ios.md, docs/android.md and
 * docs/card-authoring.md, "Reading a card aloud"). Every app reads a body's lines with `readBody` in the body's frame:
 * the iPhone in a content world of its own (`CardRead.generated.js`), Android beside the body's scripts
 * (`readAloudFrame.ts`), the Mac inside the frame bridge's closure (`frameRead.generated.ts`); the iPhone and the Mac
 * name a tap's line with `lineAt`. It returns plain facts: the words of each line and whether its option is recommended.
 * Each app words "recommended" and adds the title and the choices itself, so no language is written here.
 */
export type ReadLine = { text: string; recommended?: true };

/** What a tap on the body names: the line it belongs to, found from the element the tap landed in. */
export type ReadMap = { lines: ReadLine[]; owners: Element[] };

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

const squash = (text: string | null | undefined): string =>
  (text ?? "").replace(/\s+/g, " ").trim();

function hidden(element: Element): boolean {
  if (element.hasAttribute("hidden") || element.getAttribute("aria-hidden") === "true") return true;
  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  return style?.display === "none" || style?.visibility === "hidden";
}

/** The words an inline run holds: its text nodes and inline elements, never a drawing's labels or a control's. */
function words(node: Node): string {
  if (node.nodeType === 3) return node.textContent ?? "";
  if (!(node instanceof Element) || hidden(node)) return "";
  const name = node.localName;
  if (SKIPPED.has(name)) return "";
  if (name === "br") return " ";
  if (name === "img") return node.getAttribute("alt") ?? "";
  return Array.from(node.childNodes, words).join("");
}

function hasBlock(element: Element): boolean {
  return Array.from(element.children).some((child) => {
    const name = child.localName;
    if (SKIPPED.has(name) || hidden(child)) return false;
    return !INLINE.has(name) && name !== "img";
  });
}

/** An option's label: the label that wraps its input, or the one that names it, or the option's own text. */
function optionWords(input: Element): string {
  const own = input.closest("label");
  if (own) return squash(words(own));
  const id = input.getAttribute("id");
  const named = id ? input.ownerDocument.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
  return squash(named ? words(named) : input.getAttribute("aria-label"));
}

export function readBody(root: Element): ReadMap {
  const lines: ReadLine[] = [];
  const owners: Element[] = [];
  const say = (text: string, owner: Element, extra: Partial<ReadLine> = {}) => {
    const spoken = squash(text);
    if (!spoken) return;
    lines.push({ text: spoken, ...extra });
    owners.push(owner);
  };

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
    else if (name === "img") say(element.getAttribute("alt") ?? "", element);
    else if (BLOCK_TEXT.has(name) && !hasBlock(element)) {
      say(words(element), element);
      chooseWithin(element);
    } else if (name === "label" && element.querySelector(OPTION_INPUTS) === null) {
      say(words(element), element);
      chooseWithin(element);
    } else run(element);
  }

  /** A container's children in order: each block child its own lines, the inline text between them one line. */
  function run(element: Element): void {
    let pending = "";
    const flush = () => {
      say(pending, element);
      pending = "";
    };
    for (const child of Array.from(element.childNodes)) {
      if (child instanceof Element && !INLINE.has(child.localName) && child.localName !== "img") {
        flush();
        walk(child);
      } else if (child instanceof Element && child.localName === "img") {
        flush();
        walk(child);
      } else {
        pending += words(child);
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
    say(element.getAttribute("aria-label") ?? "", element);
    for (const child of Array.from(element.children)) {
      if (child.localName === "figcaption") continue;
      walk(child);
    }
    const caption = element.querySelector(":scope > figcaption");
    if (caption && !hidden(caption)) say(words(caption), caption);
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
    if (summary) say(words(summary), summary);
    if (!element.hasAttribute("open")) return;
    for (const child of Array.from(element.children)) if (child !== summary) walk(child);
  }

  /** A question: its legend, then each option's label in order, recommended ones marked, and what else it holds. */
  function fieldset(element: Element): void {
    for (const child of Array.from(element.children)) {
      if (child.localName === "legend") say(words(child), child);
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
      say(optionWords(input), label ?? input, marked ? { recommended: true } : {});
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
      say(
        option.textContent ?? "",
        option,
        option.hasAttribute("data-inf-recommended") ? { recommended: true } : {},
      );
    }
  }

  /** A table row by row: each row's cells in order, as one line. */
  function table(element: Element): void {
    for (const row of Array.from(element.querySelectorAll("tr"))) {
      if (hidden(row)) continue;
      const cells = Array.from(row.children)
        .map((cell) => squash(words(cell)))
        .filter(Boolean);
      say(cells.join(", "), row);
    }
  }

  run(root);
  return { lines, owners };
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
