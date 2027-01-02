import { randomUUID } from "node:crypto";
import { ANYTHING_ELSE_ANSWER, CARD_WRITTEN_MAX, type CardAnswer } from "@shared/cardAnswers";
import type { ShellEffect } from "@shared/cards";
import type { InvokeResponse } from "@shared/ipc";
import { PRESS_SHOWN_MS } from "@shared/screens";
import { z } from "zod";
import { readVersion } from "./connectorCardViews";
import { heldBack, NOT_ANSWERING_IN_REPLY, WHO_ALLOWS } from "./connectorConsentWords";
import type { Allowed, Card, ConnectorHost } from "./connectorTools";
import { answer, files, images, text } from "./fork_toolParts";
import { needsWindow } from "./grants";
import { ToolRefused } from "./toolRefusals";
import { type GivenAnswer, windowAnswers } from "./windowAnswers";

/**
 * Fork: how a connected service answers a card (docs/connector.md): the press
 * of a button, which `choose` asks for, and `reply`, words in its thread with
 * picks for its questions beside them. A chat line and `window_run` press
 * through `pressCard` too, so every press meets the same version check, the
 * same reading of answers and the same gate.
 */

export type PressReach = {
  host: Pick<ConnectorHost, "dispatch" | "holds" | "opens" | "screens">;
  /** The open card at the version the program read; throws in words when it changed or closed since. */
  cardAt: (id: string, version: string, service: string) => Promise<Card>;
  /** The card as it stands now, open or closed. */
  stateOf: (id: string, service: string) => Promise<Record<string, unknown>>;
  wait: (ms: number) => Promise<void>;
};

export type PressAsked = {
  card: string;
  version: string;
  button: string;
  answers?: GivenAnswer[];
  words?: string;
  files?: { name: string; text: string }[];
  images?: { mimeType: string; data: string; name?: string }[];
};

/** The press itself, with the version the service read, as the window's footer click sends it. */
export async function pressCard(
  reach: PressReach,
  service: string,
  input: PressAsked,
): Promise<Record<string, unknown>> {
  const open = await reach.cardAt(input.card, input.version, service);
  const button = open.actions?.find((one) => one.id === input.button);
  if (!button)
    throw new ToolRefused(
      `Card ${open.id} has no button ${input.button}; buttons: ${(open.actions ?? []).map((one) => one.id).join(", ") || "none"}`,
    );
  const read = windowAnswers(open, input.answers ?? [], input.words);
  if ("refusal" in read) throw new ToolRefused(read.refusal);
  const { answers, missing } = read;
  // The window's footer holds its default button until every required question has an answer.
  if (button.default && missing.length > 0)
    throw new ToolRefused(
      `Card ${open.id} waits for an answer to ${missing.join(", ")} before its default button ${button.id}, as the window does; nothing was pressed`,
    );
  const chrome = {
    answers,
    ...(input.files?.length ? { files: input.files } : {}),
    ...(input.images?.length ? { images: input.images } : {}),
  };
  // Asked only of a press the gate will let through, so a program that lacks a
  // consent hears of that first, and its pick is kept.
  if (needsWindow(button) && !reach.host.holds(open.id).has(button.id)) {
    const there = await reach.host.opens(null);
    if (!there.ran)
      throw new ToolRefused(
        `${button.label} opens a page in Infinitary's window on the first mate's computer, and none can open it now: ${there.message} Nothing was pressed and card ${open.id} is still up. Press it again once that window is open and shows this first mate.`,
      );
  }
  // Every screen that shows the card draws the press first, so the captain
  // sees which button the service pressed before the card leaves
  // (docs/screens.md, "A program's press").
  const screens = reach.host.screens;
  const drawn = screens?.press(open.id, button.id) ?? "none";
  if (drawn === "seen") await reach.wait(PRESS_SHOWN_MS);
  let result: InvokeResponse<"inf:cards:act">;
  try {
    result = (await reach.host.dispatch("inf:cards:act", [
      open.id,
      button.id,
      "chrome",
      answers.length > 0 || input.files?.length || input.images?.length ? chrome : null,
      { id: `connector-${randomUUID()}`, ...readVersion(input.version) },
    ])) as InvokeResponse<"inf:cards:act">;
  } finally {
    // After the act's own card push, so a card the press closed is gone
    // before its button would be drawn unpressed.
    if (drawn !== "none") screens?.release(open.id, button.id);
  }
  if (result.refusal) throw new ToolRefused(result.refusal);
  const opened = result.effect ? await openedWords(reach, result.effect) : undefined;
  const now = await reach.stateOf(open.id, service);
  return {
    card: open.id,
    pressed: button.label,
    ...(opened ? { window: opened } : {}),
    now: button.until && now.state === "closed" ? { ...now, comes_back: button.until } : now,
  };
}

/**
 * Hands what a press opens to the window and says what came of it. The page
 * is named by its target alone: the effect can carry a card page's private
 * address or the name of a token's account, which are the window's to use.
 */
async function openedWords(reach: PressReach, effect: ShellEffect): Promise<string> {
  const { ran, message } = await reach.host.opens(effect);
  return ran
    ? `This button opened ${effect.target} in Infinitary's window on the first mate's computer.`
    : `This button also opens ${effect.target} in Infinitary's window on the first mate's computer, and the window did not say it opened: ${message} Open it there if it has not.`;
}

export function chooseTool(reach: PressReach) {
  return {
    name: "choose",
    ability: "answer" as const,
    description: (allowed: Allowed) =>
      [
        `Press a button on a card as the window's footer click does: name the version card gave, answer questions by name with the option values card lists, one value unless card marks the question multiple (written, up to ${CARD_WRITTEN_MAX} characters, for a Something else row), and add the card's field as words, files and pictures.`,
        "A question you leave out sends what the window sends untouched: what it arrives picked or prefilled with, or the Default of an optional question with a recommended option. The default button waits until every required question has an answer; another button sends what there is. Not until is a button like any other.",
        "Answers with now, the card as it stands after the press: open with its new version, or closed with how it ended and the answers recorded. A card redrawn or closed since you read it is not pressed; the answer is a version conflict carrying the card as it is now.",
        heldBack(allowed),
      ].join(" "),
    input: z.strictObject({
      card: text(128),
      version: text(256),
      button: text(128),
      answers: z.array(answer).max(100).optional(),
      words: z.string().max(20_000).optional(),
      files: files.optional(),
      images: images.optional(),
    }),
    run: (input: PressAsked, caller: { service: string }) =>
      pressCard(reach, caller.service, input),
  };
}

export type ReplyReach = {
  host: Pick<ConnectorHost, "dispatch">;
  openCard: (id: string, service: string) => Promise<Card>;
  /** Whether the service was allowed to answer cards. */
  answersCards: (service: string) => boolean;
};

/**
 * The answers a reply carries, as the window's reply sends its reading:
 * every question the card asks, with the program's picks in place of the
 * untouched state and the card's field left out, since the reply's words
 * are what that field holds. Giving a card's questions answers is
 * answering cards, so a program without that ability is refused.
 */
function replyAnswers(
  reach: ReplyReach,
  service: string,
  open: Card,
  given: GivenAnswer[],
): CardAnswer[] {
  if (given.length === 0) return [];
  if (!reach.answersCards(service))
    throw new ToolRefused(
      `${service} was not allowed to answer cards, so this reply with answers was not sent; words alone go to the card's thread, and ${WHO_ALLOWS}, in Infinitary's Settings, Integrations`,
    );
  if (given.some((one) => one.name === ANYTHING_ELSE_ANSWER))
    throw new ToolRefused(
      `${ANYTHING_ELSE_ANSWER} is the card's own field, and a reply's words are what that field holds; give them as words`,
    );
  const read = windowAnswers(open, given, undefined);
  if ("refusal" in read) throw new ToolRefused(read.refusal);
  return read.answers;
}

const replyInput = z.strictObject({
  card: text(128),
  words: text(),
  answers: z.array(answer).max(100).optional(),
  files: files.optional(),
});

export function replyTool(reach: ReplyReach) {
  return {
    name: "reply",
    ability: "talk" as const,
    description: (allowed: Allowed) =>
      allowed.abilities.includes("answer")
        ? `Write in a card's thread, with files; it presses no button and the card stays open. answers sends your picks for the card's questions beside the words, as the captain's reply from the window does: question names and the option values card lists, one value unless card marks the question multiple, written (up to ${CARD_WRITTEN_MAX} characters) for a Something else row, and a question you leave out goes as the window sends it untouched. The card's author reads them as context for your words, not as a choice.`
        : `Write in a card's thread, with files; it presses no button. ${NOT_ANSWERING_IN_REPLY}`,
    input: replyInput,
    offered: (allowed: Allowed) =>
      allowed.abilities.includes("answer") ? replyInput : replyInput.omit({ answers: true }),
    run: async (
      input: { card: string; words: string; answers?: GivenAnswer[]; files?: unknown },
      caller: { service: string },
    ) => {
      const open = await reach.openCard(input.card, caller.service);
      const answers = replyAnswers(reach, caller.service, open, input.answers ?? []);
      await reach.host.dispatch("inf:cards:reply", [
        input.card,
        {
          text: input.words,
          ...(input.files ? { files: input.files } : {}),
          ...(answers.length > 0 ? { answers } : {}),
        },
      ]);
      return { card: input.card, replied: "yes" };
    },
  };
}
