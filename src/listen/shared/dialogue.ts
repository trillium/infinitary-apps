import { formatList, formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { type Command, type Heard, heardOf, labelNamed, type SpokenWords } from "./spoken";
import {
  type ListenAct,
  type ListenAnswer,
  type ListenCard,
  type ListenQuestion,
  NOTE_DONE_BUTTON,
} from "./view";

/**
 * One card's spoken exchange in Infinitary Listen (docs/listen.md,
 * "Answering by voice"): each question the card asks, one at a time, then
 * its buttons; a press waits for a spoken yes, and a button only the
 * window presses is named as such and never pressed. The exchange only
 * decides what to say and what to send; the window speaks and sends.
 */

/** Kinds of field whose answer is the words said. */
const WORD_KINDS = new Set(["text", "textarea", "search", "email", "url", "tel"]);

export type Stage =
  | { at: "question"; index: number }
  | { at: "choices" }
  | { at: "confirm"; choice: number }
  | { at: "sending"; choice: number };

export type Dialogue = { card: ListenCard; stage: Stage; answers: ListenAnswer[] };

export type Turn = {
  dialogue: Dialogue;
  /** What to say, in order; empty says nothing new. */
  say: string[];
  send?: ListenAct;
  /** Move to the next or the previous card. */
  move?: "next" | "back";
  /** Stop speaking. */
  stop?: true;
  /** Say the card again from its title. */
  again?: true;
  /** Bring the figures below or above the ones in view into view. */
  scroll?: "down" | "up";
};

/** The questions Listen asks aloud: those with options or words for an answer. */
export function spokenQuestions(card: ListenCard): ListenQuestion[] {
  return card.questions.filter(
    (one) => one.options.length > 0 || one.writeIn || WORD_KINDS.has(one.kind),
  );
}

export function begin(card: ListenCard): Dialogue {
  const asked = spokenQuestions(card);
  return {
    card,
    stage: asked.length > 0 ? { at: "question", index: 0 } : { at: "choices" },
    answers: [],
  };
}

/** The labels a pick is read against at this stage. */
function labelsAt(dialogue: Dialogue): string[] {
  const stage = dialogue.stage;
  if (stage.at === "question")
    return spokenQuestions(dialogue.card)[stage.index]?.options.map((one) => one.label) ?? [];
  if (dialogue.card.note) return [dialogue.card.note.label];
  return dialogue.card.choices.map((one) => one.label);
}

function questionPrompt(question: ListenQuestion): string[] {
  const lines = [question.legend];
  for (const [at, option] of question.options.entries()) {
    const fill = { number: formatNumber(at + 1), label: option.label };
    lines.push(option.recommended ? m.listenSaysOptionRecommended(fill) : m.listenSaysOption(fill));
  }
  if (question.options.length === 0) lines.push(m.listenSaysSayAnswer());
  else if (question.writeIn) lines.push(m.listenSaysOwnWords());
  if (question.multiple) lines.push(m.listenSaysSeveral());
  if (!question.required) lines.push(m.listenSaysOptional());
  return lines;
}

function choicesPrompt(card: ListenCard): string[] {
  if (card.note) return [m.listenSaysNote({ label: card.note.label })];
  return [
    m.listenSaysChoices(),
    ...card.choices.map((choice, at) => {
      const fill = { number: formatNumber(at + 1), label: choice.label };
      if (choice.windowOnly) return m.listenSaysChoiceWindowOnly(fill);
      return choice.isDefault ? m.listenSaysChoiceDefault(fill) : m.listenSaysOption(fill);
    }),
  ];
}

/** What Listen says to ask for the current stage's answer. */
export function promptOf(dialogue: Dialogue): string[] {
  const stage = dialogue.stage;
  if (stage.at === "question") {
    const question = spokenQuestions(dialogue.card)[stage.index];
    return question ? questionPrompt(question) : choicesPrompt(dialogue.card);
  }
  if (stage.at === "confirm") return [confirmWords(dialogue, stage.choice)];
  if (stage.at === "sending") return [];
  return choicesPrompt(dialogue.card);
}

function labelOf(dialogue: Dialogue, choice: number): string {
  return dialogue.card.note?.label ?? dialogue.card.choices[choice]?.label ?? "";
}

function confirmWords(dialogue: Dialogue, choice: number): string {
  return m.listenSaysConfirm({ label: labelOf(dialogue, choice) });
}

function withStage(dialogue: Dialogue, stage: Stage): Dialogue {
  return { ...dialogue, stage };
}

/** The stage after a question: the next one asked, else the choices. */
function afterQuestion(dialogue: Dialogue, index: number): Stage {
  return index + 1 < spokenQuestions(dialogue.card).length
    ? { at: "question", index: index + 1 }
    : { at: "choices" };
}

function answered(dialogue: Dialogue, answer: ListenAnswer, index: number): Turn {
  const answers = [...dialogue.answers.filter((one) => one.name !== answer.name), answer];
  const next = { ...dialogue, answers, stage: afterQuestion(dialogue, index) };
  const question = spokenQuestions(dialogue.card)[index];
  const said =
    answer.written ??
    formatList(
      answer.values.map(
        (value) => question?.options.find((one) => one.value === value)?.label ?? value,
      ),
    );
  return { dialogue: next, say: [m.listenSaysAnswered({ answer: said }), ...promptOf(next)] };
}

/** The first required question still without an answer, which holds the default button as the window does. */
function unanswered(dialogue: Dialogue): number | undefined {
  const asked = spokenQuestions(dialogue.card);
  const at = asked.findIndex(
    (one) => one.required && !dialogue.answers.some((answer) => answer.name === one.name),
  );
  return at >= 0 ? at : undefined;
}

function unheard(dialogue: Dialogue, text: string): Turn {
  return { dialogue, say: [m.listenSaysUnheard({ words: text.trim() })] };
}

function command(dialogue: Dialogue, said: Command, text: string): Turn {
  const stage = dialogue.stage;
  switch (said) {
    case "stop":
      return { dialogue, say: [], stop: true };
    case "repeat":
      return { dialogue, say: promptOf(dialogue) };
    case "summary":
      return { dialogue, say: [], again: true };
    case "next":
      return { dialogue, say: [], move: "next" };
    case "back":
      return { dialogue, say: [], move: "back" };
    case "down":
    case "up":
      return { dialogue, say: [], scroll: said };
    case "choices": {
      const next = withStage(dialogue, { at: "choices" });
      return { dialogue: next, say: promptOf(next) };
    }
    case "skip": {
      if (stage.at !== "question") return unheard(dialogue, text);
      const question = spokenQuestions(dialogue.card)[stage.index];
      if (question?.required) return { dialogue, say: [m.listenSaysNeedsAnswer()] };
      const next = withStage(dialogue, afterQuestion(dialogue, stage.index));
      return { dialogue: next, say: promptOf(next) };
    }
    case "yes": {
      if (stage.at !== "confirm") return unheard(dialogue, text);
      return send(dialogue, stage.choice);
    }
    case "no": {
      if (stage.at !== "confirm") return unheard(dialogue, text);
      const next = withStage(dialogue, { at: "choices" });
      return { dialogue: next, say: promptOf(next) };
    }
  }
}

function send(dialogue: Dialogue, choice: number): Turn {
  const card = dialogue.card;
  const button = card.note ? NOTE_DONE_BUTTON : card.choices[choice]?.id;
  if (button === undefined) return { dialogue, say: promptOf(dialogue) };
  return {
    dialogue: withStage(dialogue, { at: "sending", choice }),
    say: [],
    send: {
      cardId: card.id,
      version: card.version,
      buttonId: button,
      answers: card.note ? [] : dialogue.answers,
    },
  };
}

function pick(dialogue: Dialogue, heard: Extract<Heard, { kind: "picks" }>, text: string): Turn {
  const stage = dialogue.stage;
  if (stage.at === "question") {
    const question = spokenQuestions(dialogue.card)[stage.index];
    if (!question) return unheard(dialogue, text);
    if (heard.picks.length > 1 && !question.multiple)
      return { dialogue, say: [m.listenSaysOnlyOne()] };
    const values = heard.picks.flatMap((at) => question.options[at]?.value ?? []);
    return answered(dialogue, { name: question.name, values }, stage.index);
  }
  if (heard.picks.length > 1) return { dialogue, say: [m.listenSaysOnlyOne()] };
  const choice = heard.picks[0] ?? 0;
  const card = dialogue.card;
  // Got it only says the note was heard; Done, which closes its task, waits for a yes like a choice.
  if (card.note && !card.note.closesTask) return send(dialogue, choice);
  const button = card.choices[choice];
  if (button?.windowOnly)
    return { dialogue, say: [m.listenSaysWindowOnly({ label: button.label })] };
  // The window holds its default button until every required question has an answer.
  const waiting = button?.isDefault ? unanswered(dialogue) : undefined;
  if (waiting !== undefined) {
    const next = withStage(dialogue, { at: "question", index: waiting });
    return { dialogue: next, say: [m.listenSaysFirstAnswer(), ...promptOf(next)] };
  }
  const next = withStage(dialogue, { at: "confirm", choice });
  return { dialogue: next, say: promptOf(next) };
}

/** Reads what the captain said at the current stage. */
export function hear(dialogue: Dialogue, text: string, words: SpokenWords): Turn {
  if (dialogue.stage.at === "sending") return { dialogue, say: [] };
  const heard = heardOf(text, labelsAt(dialogue), words);
  if (heard.kind === "command") return command(dialogue, heard.command, text);
  if (heard.kind === "picks") return pick(dialogue, heard, text);
  const stage = dialogue.stage;
  if (stage.at === "question") {
    // A button named by its own words while a question is asked is that button,
    // never the question's own-words answer.
    const button = labelNamed(
      text,
      dialogue.card.choices.map((one) => one.label),
      words,
    );
    if (button !== undefined && !dialogue.card.note)
      return pick(withStage(dialogue, { at: "choices" }), { kind: "picks", picks: [button] }, text);
    const question = spokenQuestions(dialogue.card)[stage.index];
    // A field with no options, or a Something else row, takes the words themselves.
    if (question && (question.options.length === 0 || question.writeIn)) {
      const written = text.trim();
      return answered(
        dialogue,
        question.options.length === 0
          ? { name: question.name, values: [written] }
          : { name: question.name, values: [], written },
        stage.index,
      );
    }
  }
  return unheard(dialogue, text);
}

/** After a press: sent moves on; refused says why and offers the choices again. */
export function afterSend(dialogue: Dialogue, result: { ok: true } | { refusal: string }): Turn {
  const stage = dialogue.stage;
  const label = stage.at === "sending" ? labelOf(dialogue, stage.choice) : "";
  if ("ok" in result) return { dialogue, say: [m.listenSaysSent({ label })], move: "next" };
  const next = withStage(dialogue, { at: "choices" });
  return {
    dialogue: next,
    say: [m.listenSaysRefused({ reason: result.refusal }), ...promptOf(next)],
  };
}
