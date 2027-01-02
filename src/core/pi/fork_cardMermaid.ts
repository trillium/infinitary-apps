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
/** A second drawing no narrower than this share of the first would shrink on a phone nearly as much. */
const WORTH_A_SECOND = 0.75;
/** The widest drawing whose type stays at 11 px in a column. */
const readableIn = (column: number) => Math.floor((column * TYPE) / MIN_RENDERED_TYPE);

/** Mermaid's colors in the app's tokens, set as the CSS variables Mermaid reads, so a graph follows the theme. */
const TOKENS: Readonly<Record<string, readonly string[]>> = {
  "--bg-1": ["background", "clusterBkg", "sectionBkgColor"],
  "--bg-2": ["mainBkg", "primaryColor"],
  "--bg-3": ["noteBkgColor", "secondaryColor"],
  "--line-2": ["primaryBorderColor", "clusterBorder", "noteBorderColor", "gridColor"],
  "--fg-3": ["lineColor", "commitLineColor"],
  "--fg-2": ["titleColor"],
  "--fg-1": ["primaryTextColor", "nodeTextColor", "noteTextColor"],
  "--accent": ["todayLineColor"],
};
/**
 * The kinds of graph a card draws, by Mermaid's own names: those that read well in the
 * app's colors, dark and light. A chart's kinds keep light fills under the theme's light words.
 */
const KINDS = [
  "flowchart-v2",
  "sequence",
  "stateDiagram",
  "classDiagram",
  "er",
  "requirement",
  "mindmap",
  "timeline",
  "gitGraph",
  "gantt",
];
/** Kinds whose words take the color of their outlines, which would be too faint to read. */
const OUTLINE_INK = /^(mindmap|timeline|git)/;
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

const CONFIG: MermaidConfig = {
  theme: "redux",
  securityLevel: "strict",
  // The app's look, never the text's (`secure` adds to what Mermaid already keeps from it).
  secure: ["theme", "themeVariables", "themeCSS", "look", "fontFamily", "fontSize"],
  themeVariables: {
    fontSize: `${TYPE}px`,
    strokeWidth: "1px",
    dropShadow: "none",
    commitLabelFontSize: `${MIN_RENDERED_TYPE}px`,
    tagLabelFontSize: `${MIN_RENDERED_TYPE}px`,
  },
  // Closer than Mermaid's own 50, so a graph shrinks less in a phone's column.
  flowchart: { minNodeWidth: 40, nodeSpacing: 20, rankSpacing: 32 },
  sequence: { mirrorActors: false, height: 36 },
  timeline: { leftMargin: 20, width: 110 },
  gantt: { useWidth: DIAGRAM_MAX_WIDTH },
};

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

/** Mermaid's svg as a card holds it: in the theme's colors, at its own size, no type under 11 px, never wider than its column. */
function inCard(drawn: RenderResult, attributes: string): string {
  const width = Math.ceil(drawn.width);
  const size = width >= DIAGRAM_MAX_WIDTH ? "100%" : String(width);
  return inTokens(
    drawn.svg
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

async function drawGraph(source: string, label: string, id: string): Promise<string> {
  const mermaid = await loaded();
  let type: string;
  let wide: RenderResult;
  let narrow: RenderResult | undefined;
  const text = () => withClasses(source, type);
  try {
    type = mermaid.detectType(source);
    if (!KINDS.includes(type))
      // i18n-exempt: served to the agent that wrote the graph, so it stays English
      throw new Error(`a card draws no Mermaid ${type}; draw that figure as inline SVG.`);
    wide = await mermaid.render(id, text(), { config: CONFIG, availableWidth: DIAGRAM_MAX_WIDTH });
    if (wide.width > readableIn(PHONE_WIDTH))
      narrow = await mermaid.render(`${id}-tall`, text(), {
        config: CONFIG,
        availableWidth: PHONE_WIDTH,
      });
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
  if (wide.width > readableIn(DIAGRAM_MAX_WIDTH))
    throw refusal(
      label,
      // i18n-exempt: served to the agent that wrote the graph, so it stays English
      `it is ${Math.ceil(wide.width)} units wide, and past ${readableIn(DIAGRAM_MAX_WIDTH)} its text would draw under ${MIN_RENDERED_TYPE} px. Shorten its labels, put fewer nodes side by side, or split it into two figures.`,
    );
  const kept = ` data-mermaid="${attribute(source)}"${/^<svg[^>]* aria-labelledby=/.test(wide.svg) ? "" : ` aria-label="${attribute(label)}"`}`;
  if (!narrow || narrow.width > wide.width * WORTH_A_SECOND) return inCard(wide, kept);
  // i18n-exempt: markup attributes, never read as words
  const drawing = (which: string) => ` data-inf-drawing="${which}" data-inf-pair="${id}"`;
  return [
    inCard(wide, `${drawing("wide")}${kept}`),
    inCard(narrow, `${drawing("tall")} aria-label="${attribute(label)}"`).replace(
      ' style="',
      ' style="display:none;',
    ),
    sizeRuleOf(id, wide.width, MIN_RENDERED_TYPE / TYPE),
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
