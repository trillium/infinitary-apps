import { HEADING_TAGS } from "@shared/cardHeadings";
import { cardWords } from "@shared/cardWords";
import { DomUtils, parseDocument } from "htmlparser2";
import { type AnyNode, type Element, isElement } from "./dom";

/**
 * What a card says, for the two ways Infinitary Listen speaks a card
 * (docs/listen.md, "What it says"): the card's own words a model condenses
 * (`cardWords`), and the points read from its outline when no model answers. A card leads with
 * its answer and gives each part a heading (docs/card-authoring.md), so its
 * lead sentence and the first sentence under each heading are its points.
 */

/** The most points Listen speaks for one card. */
export const MOST_POINTS = 6;
/** The most words one point keeps when it is read from the card. */
const POINT_WORDS = 40;
/** The most characters of a card the model reads. */
export const MODEL_TEXT_MAX = 12_000;

// Folds, figures and questions are no points (see outlinePoints), so their words are not read as text.
const SKIPPED = new Set([
  "script",
  "style",
  "template",
  "svg",
  "noscript",
  "details",
  "figure",
  "fieldset",
]);
const BLOCKS = new Set(["p", "li", "dd", "blockquote"]);

type Block = { kind: "heading" | "text"; words: string };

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
 * the card's own words (`cardWords`, the same reading the task record keeps),
 * and the buttons named so the model knows the choice without reading it out.
 */
export function modelText(card: { title: string; body: string }, buttons: string[]): string {
  const text = [
    `Title: ${card.title}`,
    "",
    cardWords(card.body),
    ...(buttons.length ? ["", `Buttons (the app reads these itself): ${buttons.join("; ")}`] : []),
  ].join("\n");
  return text.length <= MODEL_TEXT_MAX ? text : `${text.slice(0, MODEL_TEXT_MAX)}…`;
}
