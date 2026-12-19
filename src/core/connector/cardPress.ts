import { type CardPressValue, cardPressValueSchema } from "@shared/cardPress";
import type { ConsentKind } from "@shared/connector";
import { KIND_WORDS } from "@shared/connectorWords";
import { cutText } from "@shared/textCut";
import { type WordsPassed, wordsScreenName } from "@shared/wordsAuthority";
import { plainWords } from "../axi/cardWords";
import { associatedTaskOf } from "../orchestrator/reviewCard";
import { consentsAsked, type GateRecord } from "./cardGate";
import { type Card, cardDetail, versionOf } from "./connectorTools";
import { windowOnlyReason } from "./grants";
import { type GivenAnswer, windowAnswers } from "./windowAnswers";

/**
 * Pressing a declared button on an open card on the captain's typed words
 * (docs/connector.md, "Words that press"): the first mate presses it as the
 * captain's click, through `CardActions.act`, once the host has checked the
 * words are theirs (`citedWordsForAct`). What is read here is typed facts of
 * the card and its button, never what the words mean.
 */

/** What `windowAnswers` read of the question answers, as `inf:cards:act` takes them. */
export type CardPressRead =
  | { ok: false; text: string }
  | {
      ok: true;
      /** The press with its answers read as the window's footer sends them. */
      value: CardPressValue;
      label: string;
      /** The words the first mate reads back before a danger or discard press, absent for any other button. */
      readback?: string;
    };

/** The card and what reads it, as the host's card stack and delivery record hold them. */
export type CardPressHost = {
  gate: GateRecord;
  /** Brings an open card to the front of the captain's stage. */
  showOpenCard(id: string): void;
  /** Whether a connected program holds a consent the captain ticked for it. */
  holds(service: string, kind: string): boolean;
};

/** A button the captain reads back before it runs: danger, or a discard. */
function readsBack(button: NonNullable<Card["actions"]>[number]): boolean {
  const flags = button as { danger?: boolean; variant?: string; effect?: { kind?: string } };
  return flags.danger === true || flags.variant === "danger" || flags.effect?.kind === "settle";
}

/**
 * Checks one press before it runs. Every refusal says why and what to do
 * next, and presses nothing: a card read at another version answers with the
 * card as it is now, a window-only button brings its card to the front, and a
 * connected program's words press only what the captain ticked for it.
 */
export function readCardPress(
  host: CardPressHost,
  input: unknown,
  words: WordsPassed,
): CardPressRead {
  const refuse = (text: string): CardPressRead => ({ ok: false, text });
  const parsed = cardPressValueSchema.safeParse(input);
  if (!parsed.success)
    // i18n-exempt: served to the first mate, a model, never shown
    return refuse(
      `card-press takes card, version, button and optional answers: ${parsed.error.issues.map((one) => one.message).join("; ")}`,
    );
  const { card: id, version, button: buttonId, answers: given } = parsed.data;
  const shared = host.gate.cards.shown(id);
  if (!shared)
    // i18n-exempt: served to the first mate, a model, never shown
    return refuse(`No open card ${id}; nothing was pressed. Read the open cards and cite one.`);
  const card = shared as unknown as Card;
  const current = versionOf(card);
  if (current !== version)
    return refuse(
      // i18n-exempt: served to the first mate, a model, never shown
      `${JSON.stringify({
        conflict: `Card ${id} was redrawn since you read it, so nothing was pressed; read it as it is now and press again with its version.`,
        card: cardDetail(card, new Map(), false),
      })}`,
    );
  const button = card.actions?.find((one) => one.id === buttonId);
  if (!button)
    return refuse(
      // i18n-exempt: served to the first mate, a model, never shown
      `Card ${id} has no button ${buttonId}; buttons: ${(card.actions ?? []).map((one) => one.id).join(", ") || "none"}`,
    );
  const asked = windowOnlyReason(button as never);
  if (asked) {
    host.showOpenCard(id);
    return refuse(
      // i18n-exempt: served to the first mate, a model, never shown
      `${button.label} on ${id} needs the captain at the window: ${
        asked === "typed"
          ? "it goes with what they type or tick in the card's own fields"
          : "it asks for an administrator's password on that computer"
      }. I brought the card to the front; nothing was pressed.`,
    );
  }
  const read = windowAnswers(card, (given ?? []) as GivenAnswer[], undefined);
  if ("refusal" in read) return refuse(read.refusal);
  if (button.default && read.missing.length > 0)
    return refuse(
      // i18n-exempt: served to the first mate, a model, never shown
      `Card ${id} waits for an answer to ${read.missing.join(", ")} before its default button ${button.id}; nothing was pressed.`,
    );
  const associated = associatedTaskOf(shared, host.gate.options.tasks).associated;
  const kinds = consentsAsked(host.gate, shared, button as never, associated);
  if (words.screen.kind === "connector") {
    const service = words.screen.service;
    const lacks = kinds.filter((kind) => !host.holds(service, kind));
    if (lacks.length > 0)
      return refuse(
        // i18n-exempt: served to the first mate, a model, never shown
        `Words that came through ${wordsScreenName(words.screen)} run only what the captain ticked for it, and it holds no ${lacks.map((kind: ConsentKind) => `"${KIND_WORDS[kind]()}"`).join(" or ")} tick, so ${button.label} on ${id} was not pressed.`,
      );
  }
  return {
    ok: true,
    label: button.label,
    value: { card: id, version, button: button.id, resolved: read.answers },
    ...(readsBack(button)
      ? {
          // i18n-exempt: host-written readback, served to the first mate to read out
          readback: `Press "${button.label}" on the card "${card.title}": ${cutText(plainWords(card.body), 400)}`,
        }
      : {}),
  };
}
