import { DIAGRAM_MAX_WIDTH, sizeRuleOf } from "@shared/cardDiagram";
import type { StagedChangePresentation } from "@shared/changePresentation";
import { parseDocument } from "htmlparser2";
import type { Mermaid, MermaidConfig, RenderResult } from "mermaid";
import { drawsMermaid } from "../prompts/fork_mermaidGuide";
import { CardRefusedError } from "../session/tools";
import { MIN_RENDERED_TYPE } from "./cardLint";

/**
 * A card's graph written as Mermaid text and drawn by the app
 * (docs/fork_card-mermaid.md). The author writes `<pre class="mermaid">`; the
 * home puts the SVG Mermaid's own library makes in its place as the card
 * arrives, in the app's theme tokens, so a card from any computer draws alike
 * and every reader gets a still drawing.
 *
 * Text Mermaid cannot read, or would draw other than as written, refuses the
 * card with Mermaid's own words, so its author fixes it in the same turn.
 */

/** The type's size in px. Mermaid's own 14 or 16 makes every box larger. */
const TYPE = 13;
/** A phone's card column, which a second drawing is laid out to fit. */
const PHONE_WIDTH = 320;
/** What a card's frame keeps beside its column, 4 px a side. */
const BESIDE = 8;
/** The size of a drawing's smallest words, as `inCard` draws them. */
function smallestType({ svg }: RenderResult): number {
  const sizes = [...svg.matchAll(/ font-size="([\d.]+)(?:px)?"/g)].map(([, size]) => Number(size));
  return Math.max(MIN_RENDERED_TYPE, Math.min(TYPE, ...sizes));
}
/** The narrowest column whose width keeps all of a drawing's words at 11 px or more. */
const columnFor = (drawn: RenderResult) =>
  Math.ceil((Math.ceil(drawn.width) * MIN_RENDERED_TYPE) / smallestType(drawn));

/** Mermaid's colors in the app's tokens, set as the CSS variables Mermaid reads, so a graph follows the theme. */
const TOKENS: Readonly<Record<string, readonly string[]>> = {
  "--bg-1": ["background", "clusterBkg", "sectionBkgColor"],
  "--bg-2": ["mainBkg", "primaryColor"],
  "--bg-3": ["noteBkgColor", "secondaryColor", "altSectionBkgColor"],
  "--line-2": ["primaryBorderColor", "clusterBorder", "noteBorderColor", "gridColor"],
  "--fg-3": ["lineColor", "commitLineColor"],
  "--fg-2": ["titleColor"],
  "--fg-1": ["primaryTextColor", "nodeTextColor", "noteTextColor"],
  "--accent": ["todayLineColor"],
};
/**
 * The kinds of graph a card draws, by Mermaid's own names: those that read well in the
 * app's colors, dark and light. A chart's kinds keep light fills under the theme's light words,
 * and a timeline is always too wide for a phone.
 */
const KINDS = [
  "flowchart-v2",
  "sequence",
  "stateDiagram",
  "classDiagram",
  "er",
  "requirement",
  "mindmap",
  "gitGraph",
  "gantt",
];
/** Kinds whose words take the color of their outlines, which would be too faint to read. */
const OUTLINE_INK = /^(mindmap|git)/;
/** Mermaid's ink on a light fill, for a node its author colored: the theme's own ink may be as light. */
const DARK_INK = "#28253d";

function themeOf(type: string): string {
  const tokens = Object.entries(TOKENS).flatMap(([token, names]) =>
    names.map((name) => `--mermaid-${name}:var(${token});`),
  );
  return [
    ...tokens,
    ...(OUTLINE_INK.test(type) ? ["--mermaid-primaryBorderColor:var(--fg-2);"] : []),
    // The card's own sheet sets these on every svg, over Mermaid's attributes.
    `font-family:var(--font-ui);font-size:${TYPE}px;`,
  ].join("");
}

/**
 * The classes a node may take, as `classDef`s in stand-in colors the drawing
 * then swaps for tokens: Mermaid's own text takes no `var()`.
 */
const CLASSES = ["lit", "ok", "warn", "danger"] as const;
const STAND_IN = (index: number, part: number) => `#0${index}ab0${part}`;
const TAKES_CLASSES = /^(flowchart|graph|state|class)/;

/** A group's title stands at its left, clear of the lines that come in at its middle. */
const TITLED = { groupTitlePosition: "top-left" } as const;
const CONFIG: MermaidConfig = {
  theme: "redux",
  securityLevel: "strict",
  // The app's look, never the text's (`secure` adds to what Mermaid already keeps from it).
  secure: ["theme", "themeVariables", "themeCSS", "look", "fontFamily", "fontSize"],
  themeVariables: {
    fontSize: `${TYPE}px`,
    strokeWidth: "1px",
    dropShadow: "none",
    commitLabelFontSize: `${TYPE}px`,
    tagLabelFontSize: `${TYPE}px`,
  },
  // Closer than Mermaid's own 50, so a graph shrinks less in a phone's column.
  flowchart: { ...TITLED, minNodeWidth: 40, nodeSpacing: 20, rankSpacing: 32 },
  state: TITLED,
  sequence: { mirrorActors: false, height: 36 },
  gantt: { useWidth: DIAGRAM_MAX_WIDTH },
};
/** Each shape's own padding, as Mermaid's theme names it. */
const PADDED = ["node", "stadium", "hexagon", "subroutine", "cylinder", "lean", "odd"];
/**
 * Slimmer and closer boxes with their words wrapped at `wrap` px, for a graph too wide for a phone
 * as it is. A participant of a sequence stays `name` px wide, since Mermaid breaks a longer word there.
 */
function slim(wrap: number, name: number): MermaidConfig {
  const boxes = { nodeSpacing: 6, rankSpacing: 28 };
  const words = { wrappingWidth: wrap, minNodeWidth: 20 };
  return {
    ...CONFIG,
    themeVariables: {
      ...CONFIG.themeVariables,
      ...Object.fromEntries(
        PADDED.flatMap((shape) => [
          [`${shape}PaddingX`, 10],
          [`${shape}PaddingY`, 12],
        ]),
      ),
      circlePadding: 8,
    },
    flowchart: { ...TITLED, ...boxes, ...words, diagramPadding: 2 },
    state: { ...TITLED, ...boxes, ...words },
    class: { ...boxes, diagramPadding: 2 },
    er: { ...boxes, diagramPadding: 2 },
    requirement: { rect_min_width: 80 },
    sequence: {
      ...CONFIG.sequence,
      width: Math.max(wrap, name),
      wrap: true,
      wrapPadding: 4,
      actorMargin: 10,
      diagramMarginX: 4,
    },
    gantt: { useWidth: PHONE_WIDTH - 20, leftPadding: 60, rightPadding: 30 },
  };
}
/** The layouts tried for a phone's column, the roomiest first. */
function layoutsForAPhone(wide: RenderResult): MermaidConfig[] {
  const names = wide.diagramType === "sequence" ? wordsOf(wide) : [];
  const longest = Math.max(
    0,
    ...names.flatMap(({ words }) => words.split(" ")).map((word) => word.length),
  );
  return [CONFIG, ...[90, 72, 60].map((wrap) => slim(wrap, longest * 7.5 + 8))];
}
/** A git graph runs across unless its first line says otherwise; the other kinds turn by themselves. */
const upright = (text: string) =>
  text.replace(/^([ \t]*gitGraph)(?:[ \t]+LR)?[ \t]*:?[ \t]*$/m, "$1 TB:");

// Loaded at the first graph: most homes draw none in a day.
let engine: Promise<Mermaid> | undefined;
const loaded = () => {
  engine ??= import("mermaid").then(({ createMermaid }) => createMermaid());
  return engine;
};

type Node = {
  name?: string;
  type: string;
  data?: string;
  attribs?: Record<string, string>;
  children?: Node[];
  parent?: Node | null;
  startIndex?: number | null;
  endIndex?: number | null;
};

const classed = (node: Node, name: string) =>
  (node.attribs?.class ?? "").split(/\s+/).includes(name);
const elements = (node: Node) =>
  (node.children ?? []).filter((child) => child.type !== "text" || child.data?.trim());

/** Whether this is a graph's block: `<pre class="mermaid">`, or a `language-mermaid` code block alone in its `<pre>`. */
function isGraph(node: Node): boolean {
  if (node.name !== "pre") return false;
  const [only, more] = elements(node);
  return (
    classed(node, "mermaid") ||
    (more === undefined && only?.name === "code" && classed(only, "language-mermaid"))
  );
}

/** A block's text as its author typed it: its tags are the graph's own words (`<br/>`, `<<interface>>`), its entities their characters. */
function textOf(block: string): string {
  const inside = block.replace(/^<pre\b[^>]*>(\s*<code\b[^>]*>)?/i, "");
  const typed = inside.replace(/(<\/code\s*>\s*)?<\/pre\s*>$/i, "").replaceAll("<", "&lt;");
  const [text] = parseDocument(typed).children as Node[];
  return (text?.data ?? "").replace(/^\n+/, "").trimEnd();
}

const attribute = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    // So a tag still ends at its first `>` for a reader that looks for one.
    .replaceAll(">", "&gt;");

function hashOf(text: string): string {
  let hash = 2166136261;
  for (const char of text) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 16777619) >>> 0;
  return hash.toString(36);
}

/** The graph's text with the app's classes it names and does not define itself. */
function withClasses(source: string, type: string): string {
  if (!TAKES_CLASSES.test(type)) return source;
  const used = CLASSES.flatMap((name, index) =>
    new RegExp(`(:::|\\bclass\\b.*\\s)${name}\\b`).test(source) &&
    !new RegExp(`\\bclassDef\\s+[\\w,]*\\b${name}\\b`).test(source)
      ? [
          // i18n-exempt: Mermaid's own text, never read as words
          `classDef ${name} fill:${STAND_IN(index, 1)},stroke:${STAND_IN(index, 2)},color:${STAND_IN(index, 3)}`,
        ]
      : [],
  );
  return [source, ...used].join("\n");
}

function inTokens(svg: string): string {
  return CLASSES.reduce((drawn, name, index) => {
    const color = name === "lit" ? "accent" : name;
    return drawn
      .replaceAll(STAND_IN(index, 1), `var(--${color}-dim)`)
      .replaceAll(STAND_IN(index, 2), `var(--${color})`)
      .replaceAll(STAND_IN(index, 3), "var(--fg-1)");
  }, svg);
}

/** A gantt's dates without those that would run into the one before. */
function spacedDates(svg: string): string {
  let clear = Number.NEGATIVE_INFINITY;
  return svg.replace(
    /(<g class="tick"[^>]*>(?:(?!<text|<\/g>).)*)<text x="([-\d.]+)"[^>]*>([^<]*)<\/text>/gs,
    (tick, mark: string, x: string, date: string) => {
      const half = (date.length * 6.5) / 2;
      if (Number(x) - half < clear) return mark;
      clear = Number(x) + half + 8;
      return tick;
    },
  );
}

/** Mermaid's svg as a card holds it: in the theme's colors, at its own size, no type under 11 px, never wider than its column. */
function inCard(drawn: RenderResult, attributes: string): string {
  const width = Math.ceil(drawn.width);
  const size = width >= DIAGRAM_MAX_WIDTH ? "100%" : String(width);
  return inTokens(
    spacedDates(drawn.svg)
      .replace(' width="100%"', ` width="${size}"`)
      .replace(/ style="max-width:[^;"]*;?/, ` style="max-width:100%;${themeOf(drawn.diagramType)}`)
      .replace(/ font-size="(?:\d|10)(?:\.\d+)?(?:px)?"/g, ` font-size="${MIN_RENDERED_TYPE}"`)
      // Mermaid names an ink only for a dark fill; on a light one its theme's dark ink stands.
      .replace(
        /<g (class="(?:node|cluster)\b[^>]*)>(?=<(?!text)\w+[^>]* fill="#)/g,
        `<g $1 style="fill:${DARK_INK};--_tc:${DARK_INK}">`,
      )
      // A function, since the author's own text may hold what a replacement string reads as its own.
      .replace("<svg", () => `<svg${attributes}`),
  );
}

/** What Mermaid says of its own settings, which the app keeps; anything else is the author's words not drawn as written. */
const OF_SETTINGS = /^(CONFIG|THEME)_/;

/** The words of a drawing by where they stand, top to bottom; a sequence's are its participants', which alone set its width. */
function wordsOf(drawn: RenderResult): { words: string; line: string; y: number }[] {
  const found: { words: string; line: string; y: number }[] = [];
  const walk = (node: Node, y: number) => {
    const moved = /translate\([^,)]*,\s*([-\d.]+)/.exec(node.attribs?.transform ?? "")?.[1];
    const at = y + Number(moved ?? 0);
    if (node.name !== "text") {
      for (const child of node.children ?? []) walk(child, at);
      return;
    }
    if (drawn.diagramType === "sequence" && !classed(node, "actor")) return;
    const lines = (node.children ?? []).map((part) =>
      (part.data ?? part.children?.[0]?.data ?? "").trim(),
    );
    const line = lines.reduce((longest, one) => (one.length > longest.length ? one : longest), "");
    if (line) found.push({ words: lines.join(" "), line, y: at + Number(node.attribs?.y ?? 0) });
  };
  walk(parseDocument(drawn.svg) as unknown as Node, 0);
  return found;
}

/** What a graph too wide for a phone says back: the words of its widest row, each with its line, and the fix. */
function tooWide(drawn: RenderResult, source: string): string {
  const all = wordsOf(drawn);
  // About what a box adds around its words, in characters.
  const wideness = (row: typeof all) => row.reduce((sum, { line }) => sum + line.length + 4, 0);
  const rows =
    drawn.diagramType === "sequence"
      ? [all]
      : all.map(({ y }) => all.filter((other) => Math.abs(other.y - y) < TYPE));
  const row = rows.reduce((widest, one) => (wideness(one) > wideness(widest) ? one : widest), []);
  const typed = source
    .split("\n")
    .map((line) => line.replace(/<br\s*\/?>/gi, " ").replace(/\s+/g, " "));
  const named = [...new Set(row.map(({ words }) => words))].map((words) => {
    const whole = new RegExp(`(?<!\\w)${words.replace(/[^\w\s]/g, "\\$&")}(?!\\w)`);
    const at = typed.findIndex((line) => whole.test(line));
    return at < 0 ? `"${words}"` : `"${words}" (line ${at + 1})`;
  });
  const width = Math.ceil(drawn.width);
  const most = Math.floor((PHONE_WIDTH * smallestType(drawn)) / MIN_RENDERED_TYPE);
  // i18n-exempt: served to the agent that wrote the graph, so it stays English
  return `laid out for a phone it is ${width} units wide, and past ${most} its words would draw under ${MIN_RENDERED_TYPE} px there. Widest part: ${named.join(", ")}. Put fewer side by side, shorten their words or break them with <br/>, or split the graph into two figures.${drawn.diagramType === "mindmap" ? " A flowchart LR draws the same tree to one side, which is narrower." : ""}`;
}

async function drawGraph(source: string, label: string, id: string): Promise<string> {
  const mermaid = await loaded();
  let type: string;
  let wide: RenderResult;
  let narrow: RenderResult | undefined;
  try {
    type = mermaid.detectType(source);
    if (!KINDS.includes(type))
      // i18n-exempt: served to the agent that wrote the graph, so it stays English
      throw new Error(`a card draws no Mermaid ${type}; draw that figure as inline SVG.`);
    const text = withClasses(source, type);
    wide = await mermaid.render(id, text, { config: CONFIG, availableWidth: DIAGRAM_MAX_WIDTH });
    if (columnFor(wide) > PHONE_WIDTH)
      for (const config of layoutsForAPhone(wide)) {
        const availableWidth = PHONE_WIDTH;
        narrow = await mermaid.render(`${id}-tall`, upright(text), { config, availableWidth });
        if (columnFor(narrow) <= PHONE_WIDTH) break;
      }
  } catch (error) {
    const said = error instanceof Error ? error.message : String(error);
    throw refusal(label, said.replace(/\nTo use a plugin's diagram.*$/s, OPENINGS));
  }
  const undrawn = wide.warnings.filter(({ code }) => !OF_SETTINGS.test(code));
  if (undrawn.length)
    throw refusal(
      label,
      // i18n-exempt: how Mermaid's own words go on to a plugin the app has none of
      undrawn.map(({ message }) => message.split(" Use @mermaid-js/")[0]).join(" "),
    );
  if (narrow && columnFor(narrow) > PHONE_WIDTH) throw refusal(label, tooWide(narrow, source));
  const kept = ` data-mermaid="${attribute(source)}"${/^<svg[^>]* aria-labelledby=/.test(wide.svg) ? "" : ` aria-label="${attribute(label)}"`}`;
  if (!narrow) return inCard(wide, kept);
  // Past the usual card's own width only the upright drawing reads.
  if (columnFor(wide) > DIAGRAM_MAX_WIDTH) return inCard(narrow, kept);
  // i18n-exempt: markup attributes, never read as words
  const drawing = (which: string) => ` data-inf-drawing="${which}" data-inf-pair="${id}"`;
  return [
    inCard(wide, `${drawing("wide")}${kept}`),
    inCard(narrow, `${drawing("tall")} aria-label="${attribute(label)}"`).replace(
      ' style="',
      ' style="display:none;',
    ),
    sizeRuleOf(id, columnFor(wide) + BESIDE, 1),
  ].join("");
}

// i18n-exempt: served to the agent that wrote the graph, so it stays English
const OPENINGS =
  "\nOpen it with its kind, such as flowchart TD, sequenceDiagram, stateDiagram-v2, classDiagram or erDiagram.";

function refusal(label: string, why: string): CardRefusedError {
  // i18n-exempt: served to the agent that wrote the graph, so it stays English
  const text = `Mermaid graph "${label}": ${why}`;
  return new CardRefusedError(`Card refused: ${text}`, "shape", text);
}

const MAY_HOLD_ONE = /\bmermaid\b/;

/** The body with each Mermaid graph drawn; the same body when it holds none. */
export async function drawMermaid(body: string): Promise<string> {
  if (!MAY_HOLD_ONE.test(body)) return body;
  const document = parseDocument(body, { withStartIndices: true, withEndIndices: true });
  const blocks: Node[] = [];
  const walk = (node: Node) => {
    if (isGraph(node)) blocks.push(node);
    else for (const child of node.children ?? []) walk(child);
  };
  walk(document as unknown as Node);
  let drawn = body;
  // Last first, so an earlier block's place still holds.
  for (const [index, block] of [...blocks.entries()].reverse()) {
    const start = block.startIndex ?? 0;
    const end = (block.endIndex ?? body.length) + 1;
    const source = textOf(body.slice(start, end));
    let figure: Node | null | undefined = block.parent;
    while (figure && figure.name !== "figure") figure = figure.parent;
    // i18n-exempt: markup an agent's card carries, in the card's own words where it gives any
    const label = figure?.attribs?.["aria-label"]?.trim() || `Graph ${index + 1}`;
    if (!drawsMermaid())
      throw refusal(
        label,
        // i18n-exempt: served to the agent that wrote the graph, so it stays English
        "Mermaid graphs in cards are turned off in Settings. Draw the figure as inline SVG.",
      );
    const svg = await drawGraph(source, label, `mermaid-${index}-${hashOf(source)}`);
    const whole = figure ? svg : `<figure aria-label="${attribute(label)}">${svg}</figure>`;
    drawn = drawn.slice(0, start) + whole + drawn.slice(end);
  }
  return drawn;
}

/** A card with its body's Mermaid graphs drawn. */
export async function withMermaidDrawn<Card extends { body: string }>(card: Card): Promise<Card> {
  const body = await drawMermaid(card.body);
  return body === card.body ? card : { ...card, body };
}

/** `use` with the card once its graphs are drawn, or at once when its body holds none. */
export function onceMermaidDrawn<Card extends { body: string }, Used>(
  card: Card,
  use: (card: Card) => Used | Promise<Used>,
): Used | Promise<Used> {
  return MAY_HOLD_ONE.test(card.body) ? withMermaidDrawn(card).then(use) : use(card);
}

/** A change story with the Mermaid graphs of its own part and sections drawn. */
export async function storyWithMermaidDrawn(
  story: StagedChangePresentation,
): Promise<StagedChangePresentation> {
  const part =
    story.whatChangedPart === undefined ? undefined : await drawMermaid(story.whatChangedPart);
  const sections =
    story.sections &&
    (await Promise.all(
      story.sections.map(async (section) =>
        "card" in section ? { ...section, card: await drawMermaid(section.card) } : section,
      ),
    ));
  return {
    ...story,
    ...(part === undefined ? {} : { whatChangedPart: part }),
    ...(sections ? { sections } : {}),
  };
}
