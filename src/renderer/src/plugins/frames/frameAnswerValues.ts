import {
  CARD_QUESTIONS_MAX_BYTES,
  type CardQuestionsGap,
  cardQuestionsBytes,
  cardQuestionsSchema,
} from "@shared/cards";
import type { FrameAnswers } from "@shared/plugins/bridge";

export function byteLength(value: unknown): number {
  const text = JSON.stringify(value) ?? "";
  return new TextEncoder().encode(text).byteLength;
}

/**
 * A collect's question definitions, validated on their own and under their
 * bound (docs/card-evidence.md): definitions the host cannot read become the
 * reason there are none, never a lost reading.
 */
export function questionsOf(message: {
  questions?: unknown;
  questionsGap?: CardQuestionsGap | undefined;
}): Pick<FrameAnswers, "questions" | "questionsGap"> {
  if (message.questions === undefined) {
    return message.questionsGap ? { questionsGap: message.questionsGap } : {};
  }
  const questions = cardQuestionsSchema.safeParse(message.questions);
  if (!questions.success) return { questionsGap: "invalid" };
  if (cardQuestionsBytes(questions.data) > CARD_QUESTIONS_MAX_BYTES) {
    return { questionsGap: "too-large" };
  }
  return { questions: questions.data };
}

/**
 * An action's answer as the frame may receive it: plain JSON data, or
 * nothing - a handler's other return values (a promise's own value, an
 * object of the window's) never cross into the frame.
 */
export function plainAnswer(answer: unknown): unknown {
  if (answer === undefined) return undefined;
  try {
    const text = JSON.stringify(answer);
    return text === undefined ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}
