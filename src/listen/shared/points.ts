import { HEADING_TAGS } from "@shared/cardHeadings";
import { hasHook } from "@shared/codeNames";
import { DomUtils, parseDocument } from "htmlparser2";
import { type AnyNode, type Element, isElement } from "./dom";

/**
 * What a card says, read from its own outline, for the two ways Infinitary
 * Listen speaks a card (docs/listen.md, "What it says"): the words a model
 * condenses, and the points spoken when no model answers. A card leads with
 * its answer and gives each part a heading (docs/card-authoring.md), so its
 * lead sentence and the first sentence under each heading are its points.
 */

/** The most points Listen speaks for one card. */
export const MOST_POINTS = 6;
/** The most words one point keeps when it is read from the card. */
const POINT_WORDS = 40;
/** The most characters of a card the model reads. */
export const MODEL_TEXT_MAX = 12_000;

const SKIPPED = new Set(["script", "style", "template", "svg", "noscript"]);
const BLOCKS = new Set(["p", "li", "dd", "blockquote"]);

type Block = { kind: "heading" | "text" | "figure" | "question" | "folded"; words: string };

const words = (node: AnyNode) => DomUtils.textContent(node).replace(/\s+/g, " ").trim();

/** The card's blocks of words in order, with what each one is. */
function blocksOf(body: string): Block[] {
  const blocks: Block[] = [];
  const walk = (children: AnyNode[]) => {
    for (const child of children) {
      if (!isElement(child)) continue;
      const node = child as Element;
      const name = node.name.toLowerCase();
      if (SKIPPED.has(name) || node.attribs.hidden !== undefined) continue;
      if (name === "details") {
        // The summary names what the fold holds, so it leads its words as a label.
        const children = node.children as AnyNode[];
        const summary = children.find(
          (one) => isElement(one) && one.name.toLowerCase() === "summary",
        );
        const label = summary ? words(summary) : "";
        const rest = children
          .filter((one) => one !== summary)
          .map(words)
          .filter((one) => one !== "")
          .join(" ");
        const said = label && rest ? `${label}: ${rest}` : label || rest;
        if (said) blocks.push({ kind: "folded", words: said });
        continue;
      }
      if (name === "figure") {
        const caption = DomUtils.findOne(
          (one) => one.name.toLowerCase() === "figcaption",
          node.children as AnyNode[],
        );
        const said = caption ? words(caption) : (node.attribs["aria-label"] ?? "").trim();
        if (said && !hasHook(node.attribs, "wording")) blocks.push({ kind: "figure", words: said });
        continue;
      }
      if (name === "fieldset") {
        const legend = DomUtils.findOne(
          (one) => one.name.toLowerCase() === "legend",
          node.children as AnyNode[],
        );
        if (legend) blocks.push({ kind: "question", words: words(legend) });
        continue;
      }
      if (HEADING_TAGS.has(name)) {
        const said = words(node);
        if (said) blocks.push({ kind: "heading", words: said });
        continue;
      }
      if (BLOCKS.has(name)) {
        const said = words(node);
        if (said) blocks.push({ kind: "text", words: said });
        continue;
      }
      walk(node.children as AnyNode[]);
    }
  };
  walk(parseDocument(body, { decodeEntities: true }).children as AnyNode[]);
  return blocks;
}

/** A sentence shorter than this, such as a lead's "Yes.", carries the next one with it. */
const SHORT_SENTENCE_WORDS = 4;

/**
 * The first sentence of some words, cut to a spoken length, without the
 * marks a list or a check row leads with, which a voice would read out.
 */
export function firstSentence(text: string): string {
  const sentences = text.replace(/^[^\p{L}\p{N}]+/u, "").split(/(?<=[.!?。！？])\s+/u);
  let sentence = sentences[0] ?? "";
  for (const next of sentences.slice(1)) {
    if (sentence.split(/\s+/).length >= SHORT_SENTENCE_WORDS) break;
    sentence = `${sentence} ${next}`;
  }
  const all = sentence.split(/\s+/);
  return all.length <= POINT_WORDS ? sentence : `${all.slice(0, POINT_WORDS).join(" ")}…`;
}

/**
 * The card's points read from its outline: its lead sentence, then each
 * heading with the first sentence under it, up to `MOST_POINTS`. Folded
 * details, figures and questions are not points: figures are drawn, and
 * questions are asked as choices.
 */
export function outlinePoints(body: string): string[] {
  const points: string[] = [];
  let heading: string | undefined;
  // The card's lead, before any heading, is its first point.
  let headingSaid = false;
  for (const block of blocksOf(body)) {
    if (block.kind === "heading") {
      heading = block.words;
      headingSaid = false;
      continue;
    }
    if (block.kind !== "text" || headingSaid) continue;
    const sentence = firstSentence(block.words);
    points.push(heading ? `${heading}: ${sentence}` : sentence);
    // Under a heading, its first sentence is its point.
    headingSaid = true;
    if (points.length >= MOST_POINTS) break;
  }
  return points;
}

/**
 * The card in plain words for the model that condenses it: its title, then
 * each block marked with what it is, the folded details last, and the
 * buttons named so the model knows the choice without reading it out.
 */
export function modelText(card: { title: string; body: string }, buttons: string[]): string {
  const blocks = blocksOf(card.body);
  const open = blocks.filter((block) => block.kind !== "folded");
  const folded = blocks.filter((block) => block.kind === "folded");
  const line = (block: Block) =>
    block.kind === "heading"
      ? `\n## ${block.words}`
      : block.kind === "figure"
        ? `[Figure: ${block.words}]`
        : block.kind === "question"
          ? `[Question: ${block.words}]`
          : block.words;
  const text = [
    `Title: ${card.title}`,
    "",
    ...open.map(line),
    ...(folded.length ? ["", "Folded details:", ...folded.map((block) => block.words)] : []),
    ...(buttons.length ? ["", `Buttons (the app reads these itself): ${buttons.join("; ")}`] : []),
  ].join("\n");
  return text.length <= MODEL_TEXT_MAX ? text : `${text.slice(0, MODEL_TEXT_MAX)}…`;
}
