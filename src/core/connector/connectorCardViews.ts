import type { QuestionReading } from "@shared/cardQuestions";
import type { PastCard } from "@shared/cards";
import { screenStepWire } from "@shared/fork_screenStep";
import { cutText } from "@shared/textCut";
import { plainWords } from "../axi/cardWords";
import type { CardHolds, Hold } from "./cardGate";
import type { Card } from "./connectorTools";
import { ToolRefused } from "./toolRefusals";
import { askedOf } from "./windowAnswers";

const WORDS_CUT = 1200;

/**
 * What a past card shows a client, from an allow-list: its words, buttons,
 * files and how it ended. The thread, model, task title and the crew's
 * own bookkeeping (risk, steps, carried words) are not a client's to read.
 */
export function pastForClient(past: PastCard): Record<string, unknown> {
  return {
    id: past.id,
    title: past.title,
    body: past.body,
    actions: past.actions.map((one) => ({ id: one.id, label: one.label })),
    ...(past.files ? { files: past.files } : {}),
    ending: past.ending,
    answers: past.answers,
  };
}

export function versionOf(card: Card): string {
  return `${card.offerId ?? ""}/${card.lifecycleId ?? ""}`;
}

export function readVersion(raw: string): { offerId?: string; lifecycleId?: string } {
  const at = raw.indexOf("/");
  // i18n-exempt: served to a connected program, which stays English
  if (at < 0 || raw.indexOf("/", at + 1) >= 0)
    throw new ToolRefused(`version is the one card or cards printed, not ${raw}`);
  const offerId = raw.slice(0, at);
  const lifecycleId = raw.slice(at + 1);
  return { ...(offerId ? { offerId } : {}), ...(lifecycleId ? { lifecycleId } : {}) };
}

/**
 * A client reads no task id and no author: they say how the crew works, not
 * what it asks (docs/connector.md, "A client of one project"). `waitsFor` is
 * the card holding a waiting step's screen, which a client does not read
 * since it may be another project's.
 */
export function cardSummary(
  card: Card,
  client = false,
  waitsFor?: string,
): Record<string, unknown> {
  return {
    id: card.id,
    title: card.title,
    ...(client ? {} : { from: card.author ?? "firstmate" }),
    ...(card.taskId && !client ? { task: card.taskId } : {}),
    version: versionOf(card),
    buttons: (card.actions ?? []).map((one) => one.id),
    ...(card.screenStep
      ? { screen_step: screenStepWire(card.screenStep, client ? undefined : waitsFor) }
      : {}),
  };
}

/** The minted names a body points at: plainWords strips them, and card_media reads by them. */
export function mediaNamesOf(body: string): { pictures: string[]; recordings: string[] } {
  const names = (pattern: RegExp) => [...new Set([...body.matchAll(pattern)].map((one) => one[0]))];
  return {
    pictures: names(/[A-Za-z0-9_-]{1,64}-[0-9a-f]{32}\.(?:png|jpg|webp)/g),
    recordings: names(/[A-Za-z0-9_-]{1,64}-[0-9a-f]{32}\.(?:mp4|gif|m4a|mp3|wav)/g),
  };
}

export function cardDetail(
  card: Card,
  holds: CardHolds,
  full: boolean,
  client = false,
  waitsFor?: string,
): Record<string, unknown> {
  const words = plainWords(card.body);
  const media = mediaNamesOf(card.body);
  return {
    ...cardSummary(card, client, waitsFor),
    words: full ? words : cutText(words, WORDS_CUT),
    ...(media.pictures.length ? { pictures: media.pictures } : {}),
    ...(media.recordings.length ? { demos: media.recordings } : {}),
    ...(card.files?.length
      ? { files: card.files.map((one) => ({ id: one.id, name: one.name, bytes: one.bytes })) }
      : {}),
    actions: buttonsOf(card, holds),
    questions: questionsAskedOf(card),
  };
}

/** Why the asking program cannot press a button now, as a read marks it. */
export function heldMark(hold: Hold | undefined): Record<string, unknown> {
  if (hold?.windowOnly) return { window_only: true };
  return hold?.lacks ? { needs_grant: hold.lacks } : {};
}

/** A card's buttons as `choose` names them, wherever a service reads the card. */
export function buttonsOf(card: Card, holds: CardHolds): Record<string, unknown>[] {
  return (card.actions ?? []).map((one) => ({
    id: one.id,
    label: one.label,
    ...(one.default ? { default: true } : {}),
    ...(one.danger ? { danger: true } : {}),
    ...(one.until ? { not_until: one.until } : {}),
    ...(one.effect ? { effect: one.effect.kind } : {}),
    ...heldMark(holds.get(one.id)),
  }));
}

/** A card's questions as `choose` takes their answers (`windowAnswers.ts`). */
export function questionsAskedOf(card: Card): Record<string, unknown>[] {
  return askedOf(card.body).map((one) => {
    const recommended = one.options.filter((option) => option.recommended);
    const picked = one.options.filter((option) => option.picked);
    return {
      name: one.name,
      kind: one.kind,
      options: one.options.map((option) => option.value),
      writeIn: one.writeIn,
      ...(one.multiple ? { multiple: true } : {}),
      required: one.required,
      ...(recommended.length ? { recommended: recommended.map((option) => option.value) } : {}),
      ...(picked.length ? { picked: picked.map((option) => option.value) } : {}),
      ...(one.prefilled.length ? { prefilled: one.prefilled } : {}),
    };
  });
}

/** How a closed card ended, from its past card, or undefined for a card the app never closed. */
export function endedState(past: PastCard | null): Record<string, unknown> | undefined {
  if (!past) return undefined;
  const { how, label, by } = past.ending;
  return {
    state: "closed",
    ending: { how, ...(label ? { label } : {}), ...(by ? { by } : {}) },
    answers: past.answers,
  };
}

/** A question's options by the numbers a chat picks them with, which are exactly the values a press accepts. */
export function numbered(question: QuestionReading): string {
  return question.options.map((option, index) => `${index + 1} ${option.value}`).join(", ");
}

/** What a chat shows for one card: its title, buttons by number and its questions. */
export function cardLine(tag: string, card: Card): string {
  const buttons = (card.actions ?? []).map((one, index) => `${index + 1} ${one.label}`).join(" · ");
  const questions = askedOf(card.body)
    .map((one) => `${one.name}${one.options.length > 0 ? `: ${numbered(one)}` : ""}`)
    .join("; ");
  // i18n-exempt: served to a connected program, which stays English
  return `${tag} ${card.title}\n${cutText(plainWords(card.body), 600)}${buttons ? `\nButtons: ${buttons}` : ""}${questions ? `\nQuestions: ${questions}` : ""}`;
}
