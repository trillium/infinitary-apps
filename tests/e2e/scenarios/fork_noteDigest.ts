import { NOTE_DIGEST_QUESTION } from "../../../src/core/decisions/fork_noteDigest";
import type { Scenario } from "../mockProvider";

/**
 * The morning digest's question on the person's own model
 * (`src/core/decisions/fork_noteDigest.ts`): the stand-in answers `unfinished`
 * for a note whose words carry `UNFINISHED_WORDS` and `finished` for any
 * other, and keeps in `asked` each of `titles` a question named. Hermetic
 * replay of what the host does with the answers, not a claim about how a
 * live model sorts notes.
 */
export const UNFINISHED_WORDS = "The Windows steps are not checked yet";

const OPENING = NOTE_DIGEST_QUESTION.instructions.split("\n")[0] ?? "";

export function noteDigestAnswers(titles: readonly string[], asked: string[]): Scenario {
  return () => (request) => {
    if (OPENING === "" || !request.body.includes(OPENING)) return undefined;
    const title = titles.find((candidate) => request.body.includes(`note_title: ${candidate}`));
    if (title) asked.push(title);
    return { text: request.body.includes(UNFINISHED_WORDS) ? "unfinished" : "finished" };
  };
}
