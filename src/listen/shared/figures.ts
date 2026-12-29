import { CARD_PICTURE_HOST, parseCardPictureFileName } from "@shared/cardPictures";
import type { RiskAssessment } from "@shared/cards";
import { hasHook } from "@shared/codeNames";
import { APP_FRAME_SCHEME } from "@shared/csp";
import * as m from "@shared/i18n/messages.generated";
import { RISK_DIMENSIONS, RISK_LABELS, riskStep, riskTone } from "@shared/risk";
import { withChosenTradeoffCharts } from "@shared/tradeoffBars";
import { DEFAULT_TRADEOFF_CHART } from "@shared/tradeoffChartStyle";
import { DomUtils, parseDocument } from "htmlparser2";
import {
  RISK_CHART_HEIGHT,
  radarPoint,
  riskRadarGeometry,
} from "../../renderer/src/design/cards/riskRadar";
import { type AnyNode, type Element, isElement } from "./dom";

/**
 * The part of a card Infinitary Listen draws: its figures and nothing it
 * would have to read (docs/listen.md, "What the window shows"). A figure is
 * a `<figure>`, a drawing or picture standing outside one, or a tradeoff
 * table the app draws as a chart; a figure folded in a `<details>` stays
 * folded away, as the rest of what a card folds is for reading. A merge
 * card's risk chart, which the card's chrome draws from its risk and never
 * its body, comes first.
 */

/** Elements that only work with a script or a person's typing, which a drawn figure never runs. */
const INERT = new Set(["script", "button", "input", "select", "textarea", "form", "iframe"]);
/** Elements whose content is never a figure of this card. */
const NOT_FIGURES = new Set(["details", "script", "template", "head", "noscript"]);

const PICTURE_URL = `${APP_FRAME_SCHEME}://${CARD_PICTURE_HOST}/`;

export type CardFigures = {
  /** The figures as markup, in the card's order, ready for a frame that runs no script. */
  html: string;
  count: number;
};

/** The minted picture names the card's figures show, which the home serves by name. */
export function pictureNamesOf(body: string): string[] {
  const names = new Set<string>();
  for (const figure of figureNodes(body).nodes)
    for (const image of DomUtils.findAll((node) => node.name === "img", [figure])) {
      const name = mintedName(image.attribs.src);
      if (name) names.add(name);
    }
  return [...names];
}

/**
 * The card's figures, each a `<figure>`: a drawing or picture outside one
 * and a drawn tradeoff table get one of their own, the chart captioned with
 * its question. `pictures` gives each minted picture name its bytes as a
 * `data:` address; a picture with none, or one from anywhere else, is left out.
 */
export function figuresOf(
  body: string,
  pictures: ReadonlyMap<string, string>,
  risk?: RiskAssessment,
): CardFigures {
  const { nodes, captions } = figureNodes(body);
  const out: string[] = risk ? [riskFigure(risk)] : [];
  for (const node of nodes) {
    inertOf(node, pictures);
    if (node.name === "img" && node.attribs.src === undefined) continue;
    const markup = DomUtils.getOuterHTML(node, { decodeEntities: false });
    if (node.name === "figure") {
      out.push(markup);
      continue;
    }
    const caption = captions.get(node);
    out.push(
      `<figure data-listen-wrapped>${markup}${caption ? `<figcaption>${escapeText(caption)}</figcaption>` : ""}</figure>`,
    );
  }
  return { html: out.join("\n"), count: out.length };
}

/**
 * How many times the main window's height Listen draws the risk chart, which
 * has the window to itself. The rings grow and the labels keep the main
 * window's size, which the geometry leaves room for at any height.
 */
const RISK_SCALE = 2;

/**
 * A merge card's risk chart as the main window draws it (`RiskChart`): its
 * rings, axes, the shape of its seven levels and a dot per level in that
 * level's color. With no pointer resting on a dot to name it, every axis
 * keeps its name in view, and the figure says what it shows.
 */
function riskFigure(risk: RiskAssessment): string {
  const { cx, cy, radius, axes, width, height } = riskRadarGeometry(
    RISK_DIMENSIONS,
    RISK_CHART_HEIGHT * RISK_SCALE,
  );
  const ring = (step: number) =>
    axes.map((axis) => radarPoint({ cx, cy }, (radius * step) / 3, axis.angle).join(",")).join(" ");
  const dots = axes.map((axis) => {
    const level = risk.declared[axis.dimension].level;
    return {
      level,
      at: radarPoint({ cx, cy }, (radius * riskStep(level)) / 3, axis.angle),
    };
  });
  const lines = [
    ...[1, 2, 3].map(
      (step) => `<polygon points="${ring(step)}" fill="none" style="stroke: var(--line-1)"/>`,
    ),
    ...axes.map((axis) => {
      const [x, y] = radarPoint({ cx, cy }, radius, axis.angle);
      return `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" style="stroke: var(--line-1)"/>`;
    }),
    `<polygon points="${dots.map((dot) => dot.at.join(",")).join(" ")}" stroke-width="1.25" stroke-linejoin="round" style="fill: var(--accent-dim); stroke: var(--accent)"/>`,
    ...axes.map(
      (axis) =>
        `<text data-risk-axis="${axis.dimension}" x="${axis.label.x}" y="${axis.label.y}" text-anchor="${axis.label.anchor}" style="fill: var(--fg-2); font-family: var(--font-mono); font-size: 11px">${escapeText(RISK_LABELS[axis.dimension].label)}</text>`,
    ),
    ...dots.map(
      (dot) =>
        `<circle cx="${dot.at[0]}" cy="${dot.at[1]}" r="4" stroke-width="1.5" style="fill: var(--${riskTone(dot.level)}); stroke: var(--bg-0)"/>`,
    ),
  ];
  return `<figure data-listen-risk><svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" aria-hidden="true">${lines.join("")}</svg><figcaption>${escapeText(m.listenRiskChart())}</figcaption></figure>`;
}

function figureNodes(body: string): { nodes: Element[]; captions: Map<Element, string> } {
  const document = parseDocument(withChosenTradeoffCharts(body, DEFAULT_TRADEOFF_CHART), {
    decodeEntities: false,
  });
  const nodes: Element[] = [];
  const captions = new Map<Element, string>();
  const walk = (children: AnyNode[], legend: string | undefined) => {
    for (const child of children) {
      if (!isElement(child)) continue;
      const node = child as Element;
      const name = node.name.toLowerCase();
      if (NOT_FIGURES.has(name) || node.attribs.hidden !== undefined) continue;
      if (name === "figure") {
        // A wording comparison is words to read, and a sound is heard on its own card.
        if (!hasHook(node.attribs, "wording") && !hasHook(node.attribs, "sound")) nodes.push(node);
        continue;
      }
      if (name === "svg" || name === "img") {
        nodes.push(node);
        continue;
      }
      if (hasHook(node.attribs, "tradeoff-chart")) {
        nodes.push(node);
        if (legend) captions.set(node, legend);
        continue;
      }
      walk(node.children as AnyNode[], name === "fieldset" ? legendOf(node) : legend);
    }
  };
  walk(document.children as AnyNode[], undefined);
  return { nodes, captions };
}

function legendOf(fieldset: Element): string | undefined {
  const legend = (fieldset.children as AnyNode[]).find(
    (child): child is Element => isElement(child) && child.name.toLowerCase() === "legend",
  );
  const words = legend ? DomUtils.textContent(legend).replace(/\s+/g, " ").trim() : "";
  return words || undefined;
}

/**
 * Strips what could run or reach out: scripts, controls, event handlers and
 * any address but a picture the home minted, which becomes its bytes. The
 * frame that draws the result runs no script either; this keeps the markup
 * itself still.
 */
function inertOf(root: Element, pictures: ReadonlyMap<string, string>): void {
  const visit = (node: Element) => {
    for (const attribute of Object.keys(node.attribs)) {
      const lower = attribute.toLowerCase();
      if (
        lower.startsWith("on") ||
        lower === "srcset" ||
        lower === "href" ||
        lower === "xlink:href"
      )
        delete node.attribs[attribute];
    }
    if (node.name.toLowerCase() === "img") {
      const name = mintedName(node.attribs.src);
      const bytes = name ? pictures.get(name) : undefined;
      if (bytes) node.attribs.src = bytes;
      else delete node.attribs.src;
    }
    for (const child of [...(node.children as AnyNode[])]) {
      if (!isElement(child)) continue;
      const element = child as Element;
      const name = element.name.toLowerCase();
      if (INERT.has(name)) {
        DomUtils.removeElement(element);
        continue;
      }
      // A picture this frame cannot show leaves no empty box behind.
      if (name === "img" && !(pictures.get(mintedName(element.attribs.src) ?? "") ?? "")) {
        DomUtils.removeElement(element);
        continue;
      }
      visit(element);
    }
  };
  visit(root);
}

function mintedName(src: string | undefined): string | undefined {
  if (!src?.startsWith(PICTURE_URL)) return undefined;
  const name = src.slice(PICTURE_URL.length);
  return parseCardPictureFileName(name) ? name : undefined;
}

function escapeText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
