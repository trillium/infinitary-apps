import { CARD_WRITTEN_MAX, withAnythingElse } from "@shared/cardAnswers";
import { type QuestionReading, questionReadings } from "@shared/cardQuestions";
import { ANYTHING_ELSE_ANSWER, type CardAnswer } from "@shared/cards";

/**
 * What a connected program's press sends for a card's questions: the
 * answers a footer click in the window sends (docs/connector.md, "The 21
 * tools"), with the program's own answers as the picks.
 */

/** One answer a program gives by a question's name. */
export type GivenAnswer = { name: string; values: string[]; written?: string };

/** The questions a program may answer: every named control but a hidden field, which the window never lets anyone change. */
export function askedOf(body: string): QuestionReading[] {
  return answerable(questionReadings(body));
}

const answerable = (readings: readonly QuestionReading[]): QuestionReading[] =>
  readings.filter((one) => one.kind !== "hidden");

const sameValues = (one: readonly string[], other: readonly string[]): boolean =>
  JSON.stringify([...one].sort()) === JSON.stringify([...other].sort());

/**
 * The answers the window's footer sends (`frameFormScript.ts`, `answerOf`):
 * every question, in the body's order; one the program left out sends what
 * it holds untouched, and a skippable one (optional, with a recommended
 * option, nothing picked) its Default marked skipped. `missing` names each
 * required question still without an answer, which holds the default button
 * as the window holds it. A value the question does not offer, words for a
 * question with no Something else row or past what that row holds, and more
 * than one value on a question that takes one are refused, since the window
 * cannot send them.
 */
export function windowAnswers(
  card: { id: string; body: string },
  given: readonly GivenAnswer[],
  words: string | undefined,
): { answers: CardAnswer[]; missing: string[] } | { refusal: string } {
  const readings = questionReadings(card.body);
  const asked = new Map(answerable(readings).map((one) => [one.name, one]));
  const picks = new Map<string, GivenAnswer>();
  // The card's field outranks an answer named anything_else, as the window's withAnythingElse has it.
  let field = words;
  for (const one of given) {
    if (one.name === ANYTHING_ELSE_ANSWER) {
      field ??= one.written ?? one.values.join("\n");
      continue;
    }
    const question = asked.get(one.name);
    if (!question)
      return {
        refusal: `Card ${card.id} asks no question ${one.name}; questions: ${[...asked.keys()].join(", ") || "none"}`,
      };
    // i18n-exempt: a refusal goes back to the connected program in English, as the tools' own words do
    if (picks.has(one.name)) return { refusal: `Answer ${one.name} once, with all its values` };
    // The window trims a Something else row's words, and sends blank words as none.
    const written = one.written?.trim() || undefined;
    if (written !== undefined && written.length > CARD_WRITTEN_MAX)
      // i18n-exempt: a refusal goes back to the connected program in English, as the tools' own words do
      return {
        refusal: `${one.name}'s written words run past ${CARD_WRITTEN_MAX} characters, the most a Something else row holds`,
      };
    const offered = question.options.map((option) => option.value);
    if (offered.length > 0 || question.writeIn) {
      const unknown = one.values.find((value) => !offered.includes(value));
      if (unknown !== undefined)
        // i18n-exempt: a refusal goes back to the connected program in English, as the tools' own words do
        return {
          refusal: `${unknown} is not an option of ${one.name}; options: ${offered.join(", ") || "none"}${question.writeIn ? ", or your own words as written" : ""}`,
        };
    }
    if (written !== undefined && !question.writeIn)
      // i18n-exempt: a refusal goes back to the connected program in English, as the tools' own words do
      return {
        refusal: `${one.name} has no Something else row, so it takes no written words; ${offered.length > 0 ? `pick from ${offered.join(", ")}` : "give the words as its value"}`,
      };
    if (!question.multiple && one.values.length + (written === undefined ? 0 : 1) > 1)
      // i18n-exempt: a refusal goes back to the connected program in English, as the tools' own words do
      return { refusal: `${one.name} takes one value` };
    picks.set(one.name, { name: one.name, values: one.values, ...(written ? { written } : {}) });
  }
  const answers: CardAnswer[] = [];
  const missing: string[] = [];
  for (const question of readings) {
    const labelOf = new Map(question.options.map((option) => [option.value, option.label]));
    const withLabels = (values: string[]) => {
      const labels = values.map((value) => labelOf.get(value) ?? "");
      return labels.some((label) => label !== "") ? { labels } : {};
    };
    const recommended = question.options
      .filter((option) => option.recommended)
      .map((option) => option.value);
    const natural = [
      ...question.options.filter((option) => option.picked).map((option) => option.value),
      ...question.prefilled,
    ];
    // What the card proposed, against which the window marks an answer changed.
    const proposed = recommended.length ? recommended : natural;
    const pick = picks.get(question.name);
    let answer: CardAnswer;
    if (pick)
      answer = {
        name: question.name,
        values: pick.values,
        ...withLabels(pick.values),
        changed: pick.written !== undefined || !sameValues(pick.values, proposed),
        ...(pick.written !== undefined ? { written: pick.written } : {}),
      };
    else if (
      !question.required &&
      recommended.length > 0 &&
      !question.options.some((option) => option.picked)
    )
      answer = {
        name: question.name,
        values: recommended,
        ...withLabels(recommended),
        changed: false,
        skipped: true,
      };
    else
      answer = {
        name: question.name,
        values: natural,
        ...withLabels(natural),
        changed: recommended.length > 0 && natural.length > 0 && !sameValues(natural, recommended),
      };
    answers.push(answer);
    const answered = answer.values.length > 0 || answer.written !== undefined;
    if (question.required && !answer.skipped && !answered) missing.push(question.name);
  }
  return { answers: withAnythingElse(answers, field ?? ""), missing };
}
