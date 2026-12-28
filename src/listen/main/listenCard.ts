import { needsWindow, windowOnlyReason } from "@core/connector/grants";
import { askedOf } from "@core/connector/windowAnswers";
import { NOTE_GOT_IT_LABEL } from "@shared/cardLeave";
import { type Card, onStage } from "@shared/cards";
import { DomUtils, parseDocument } from "htmlparser2";
import { type AnyNode, type Element, isElement } from "../shared/dom";
import type { ListenCard, ListenQuestion } from "../shared/view";

/**
 * A card as Infinitary Listen reads it out (docs/listen.md, "What it
 * says"): its title, its questions with the words that ask them, and its
 * buttons. The questions are the ones a connected program may answer
 * (`askedOf`), so a voice answer sends what a footer click in the window
 * sends.
 */

const words = (node: AnyNode) => DomUtils.textContent(node).replace(/\s+/g, " ").trim();

/**
 * The words that ask each named question: the legend of the fieldset that
 * holds its controls, or else the label bound to its lone field.
 */
export function legendsOf(body: string): Map<string, string> {
  const legends = new Map<string, string>();
  const labels = new Map<string, string>();
  const document = parseDocument(body, { decodeEntities: true });
  const all = DomUtils.findAll(() => true, document.children as AnyNode[]) as Element[];
  for (const label of all.filter((one) => one.name.toLowerCase() === "label"))
    if (label.attribs.for) labels.set(label.attribs.for, words(label));
  const controls = all.filter((one) =>
    ["input", "select", "textarea"].includes(one.name.toLowerCase()),
  );
  for (const control of controls) {
    const name = control.attribs.name;
    if (!name || legends.has(name)) continue;
    let legend: string | undefined;
    for (
      let up = control.parent as Element | null;
      up && !legend;
      up = up.parent as Element | null
    ) {
      if (!isElement(up) || up.name.toLowerCase() !== "fieldset") continue;
      const own = DomUtils.findOne(
        (one) => one.name.toLowerCase() === "legend",
        up.children as AnyNode[],
        false,
      );
      if (own) legend = words(own);
    }
    legend ??= control.attribs.id ? labels.get(control.attribs.id) : undefined;
    legend ??= control.attribs["aria-label"]?.trim();
    if (legend) legends.set(name, legend);
  }
  return legends;
}

function questionsOf(body: string): ListenQuestion[] {
  const legends = legendsOf(body);
  return askedOf(body).map((reading) => ({
    name: reading.name,
    legend: legends.get(reading.name) ?? reading.name,
    kind: reading.kind,
    required: reading.required,
    multiple: reading.multiple,
    writeIn: reading.writeIn,
    options: reading.options.map((option) => ({
      value: option.value,
      label: option.label,
      recommended: option.recommended,
    })),
  }));
}

export function listenCardOf(card: Card): ListenCard {
  const note = card.actions.length === 0;
  return {
    id: card.id,
    title: card.title,
    version: {
      ...(card.offerId ? { offerId: card.offerId } : {}),
      ...(card.lifecycleId ? { lifecycleId: card.lifecycleId } : {}),
    },
    questions: note ? [] : questionsOf(card.body),
    choices: card.actions.map((action) => ({
      id: action.id,
      label: action.label,
      isDefault: action.default === true,
      // Listen has no screens or browser to open, so an open button stays the window's too.
      windowOnly:
        windowOnlyReason(action) !== undefined ||
        needsWindow(action) ||
        action.effect?.kind === "open",
    })),
    ...(note
      ? {
          note: {
            label: card.noteDone?.label ?? NOTE_GOT_IT_LABEL,
            closesTask: card.noteDone?.closesTask === true,
          },
        }
      : {}),
  };
}

/**
 * The cards Listen offers: those the window's stack shows (`stack.ts`), in
 * the snapshot's stack order, finished drawing and still open. A card put
 * away or ended stays the window's.
 */
export function stageCards(snapshot: readonly Card[]): Card[] {
  return snapshot.filter(
    (card) =>
      card.status === "ready" && onStage(card) && !card.minimized && card.ended === undefined,
  );
}
