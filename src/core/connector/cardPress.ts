import { cardVersion } from "@shared/cardButtonWords";
import { type CardPressValue, cardPressValueSchema } from "@shared/cardPress";
import { ANYTHING_ELSE_ANSWER } from "@shared/cards";
import type { ConsentKind } from "@shared/connector";
import { KIND_WORDS } from "@shared/connectorWords";
import { cutText } from "@shared/textCut";
import { type WordsPassed, wordsScreenName } from "@shared/wordsAuthority";
import { plainWords } from "../axi/cardWords";
import { associatedTaskOf } from "../orchestrator/reviewCard";
import { consentsAsked, type GateRecord } from "./cardGate";
import { cardDetail } from "./connectorCardViews";
import type { Card } from "./connectorTools";
import { needsWindow, windowOnlyReason, windowOnlyWhy } from "./grants";
import { askedOf, type GivenAnswer, windowAnswers } from "./windowAnswers";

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
      /** The card's title, which the Activity line names beside the button's label. */
      title: string;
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
  /** Whether Run card commands from any window is on, so the captain's typed words may press Run on a computer. */
  cardCommandsOn?: () => boolean;
  /** Whether a window can take a page a button opens, asked before such a button is pressed. */
  windowTakes(words: WordsPassed): Promise<{ ran: boolean; message: string }>;
};

/** The control kinds whose answer is prose rather than a pick or a typed fact. */
const FREE_TEXT: ReadonlySet<string> = new Set([
  "text",
  "textarea",
  "search",
  "email",
  "url",
  "tel",
]);

/** The captain's words as they are compared with an answer written in them: case and spacing do not matter. */
const squash = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Checks one press before it runs. Every refusal says why and what to do
 * next, and presses nothing: a card read at another version answers with the
 * card as it is now, a window-only button brings its card to the front, and a
 * connected program's words press only what the captain ticked for it.
 */
export async function readCardPress(
  host: CardPressHost,
  input: unknown,
  words: WordsPassed,
): Promise<CardPressRead> {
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
  const current = cardVersion(card);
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
  // Run on a computer opens where the step names, not where a window stands, so the captain's own typed words press it; a connected program's words never do.
  const onTheirWords =
    asked === "terminal" && host.cardCommandsOn?.() === true && words.screen.kind !== "connector";
  if (asked && !onTheirWords) {
    host.showOpenCard(id);
    return refuse(
      // i18n-exempt: served to the first mate, a model, never shown
      `${button.label} on ${id} needs the captain at the window: ${windowOnlyWhy(asked)}. I brought the card to the front; nothing was pressed.`,
    );
  }
  const read = windowAnswers(card, (given ?? []) as GivenAnswer[], undefined);
  if ("refusal" in read) return refuse(read.refusal);
  // Prose the captain's words stand for is quoted from them and never composed here: a Something else
  // row, anything_else and a free-text field. A pick among options, a number or a date is a typed fact.
  const prose = new Set(
    askedOf(card.body)
      .filter((one) => FREE_TEXT.has(one.kind))
      .map((one) => one.name),
  );
  const spoken = squash(words.words);
  for (const one of given ?? []) {
    const typed = [
      ...(one.written ? [one.written] : []),
      ...(one.name === ANYTHING_ELSE_ANSWER || prose.has(one.name) ? one.values : []),
    ];
    const unspoken = typed.find((text) => text.trim() !== "" && !spoken.includes(squash(text)));
    if (unspoken !== undefined)
      return refuse(
        // i18n-exempt: served to the first mate, a model, never shown
        `An answer in words must be quoted from the captain's cited words, and "${unspoken}" is not in them; nothing was pressed.`,
      );
  }
  if (button.default && read.missing.length > 0)
    return refuse(
      // i18n-exempt: served to the first mate, a model, never shown
      `Card ${id} waits for an answer to ${read.missing.join(", ")} before its default button ${button.id}; nothing was pressed.`,
    );
  const associated = associatedTaskOf(shared, host.gate.options.tasks).associated;
  const kinds = consentsAsked(host.gate, shared, button as never, associated);
  if (words.screen.kind === "connector") {
    const service = words.screen.service;
    // A program's own choose tool needs the answer ability too.
    if (!host.holds(service, "answer"))
      return refuse(
        // i18n-exempt: served to the first mate, a model, never shown
        `Words that came through ${wordsScreenName(words.screen)} press a card only when the captain allowed it to answer cards, and it was not, so ${button.label} on ${id} was not pressed.`,
      );
    // A program's words never widen its own ticks.
    if (kinds.includes("connector"))
      return refuse(
        // i18n-exempt: served to the first mate, a model, never shown
        `Words that came through ${wordsScreenName(words.screen)} never press a button that sets what a program may do; only your screen or command does, so ${button.label} on ${id} was not pressed.`,
      );
    const lacks = kinds.filter((kind) => !host.holds(service, kind));
    if (lacks.length > 0)
      return refuse(
        // i18n-exempt: served to the first mate, a model, never shown
        `Words that came through ${wordsScreenName(words.screen)} run only what the captain ticked for it, and it holds no ${lacks.map((kind: ConsentKind) => `"${KIND_WORDS[kind]()}"`).join(" or ")} tick, so ${button.label} on ${id} was not pressed.`,
      );
  }
  // A button that works through a page is pressed only when a window can open it.
  if (needsWindow(button as never)) {
    const there = await host.windowTakes(words);
    if (!there.ran)
      return refuse(
        // i18n-exempt: served to the first mate, a model, never shown
        `${button.label} opens a page in the captain's window, and none can open it now: ${there.message} Nothing was pressed and card ${id} is still up.`,
      );
  }
  return {
    ok: true,
    label: button.label,
    title: card.title,
    value: { card: id, version, button: button.id, resolved: read.answers },
    ...(kinds.includes("danger") || kinds.includes("discard")
      ? {
          // i18n-exempt: host-written readback, served to the first mate to read out
          readback: `Press "${button.label}" on the card "${card.title}": ${cutText(plainWords(card.body), 400)}${answerWords(card.body, read.answers)}`,
        }
      : {}),
  };
}

/** The answers the press sends in the card's own words (labels and prompts), so the captain hears what goes with it; hidden fields are left out. */
function answerWords(
  body: string,
  answers: readonly { name: string; values: string[]; labels?: string[]; written?: string }[],
): string {
  const prompts = new Map(askedOf(body).map((one) => [one.name, one.prompt]));
  const said = answers
    .filter(
      (one) =>
        (one.name === ANYTHING_ELSE_ANSWER || prompts.has(one.name)) &&
        (one.values.length > 0 || one.written),
    )
    .map((one) => {
      const given = [...(one.labels ?? one.values), ...(one.written ? [one.written] : [])];
      const prompt = prompts.get(one.name);
      // The card's own words field has no prompt of its own.
      // i18n-exempt: host-written readback, served to the first mate to read out
      return `${one.name === ANYTHING_ELSE_ANSWER ? "your words: " : prompt ? `${prompt}: ` : ""}${given.join(", ")}`;
    });
  // i18n-exempt: host-written readback, served to the first mate to read out
  return said.length > 0 ? ` With ${said.join("; ")}.` : "";
}
