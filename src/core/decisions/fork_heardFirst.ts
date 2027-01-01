import type { EventScreenModels } from "./eventScreen";
import {
  type MergeDirection,
  type MergeFacts,
  type MergeReaders,
  readMergeQuestion,
} from "./mergeQuestion";
import { permitsMerging } from "./mergeWords";

const heardFromPerson = (d: MergeDirection): boolean =>
  Boolean(d.heard) && d.origin === "captain-turn";

/**
 * The merge question, asked of the directions the person was heard giving on their own as well,
 * when one of them permits merging and others were not heard. What those settle stands.
 *
 * The question prefers any ask to a permission and is never told to weigh who said it, so served
 * together, a direction nobody heard from the person took back a merge they were heard permitting:
 * one on which sign-in reaches the code host held changes that three heard directions let merge,
 * and rewording it changed nothing. An unheard direction still decides wherever the heard ones
 * settle nothing, and one that forbids every merge holds first, since a person may say that where
 * the app keeps no mark of hearing it, such as on a voice call.
 *
 * Both are asked at once: one answer can take most of the offer's deadline, and an unheard ask
 * that ran out of time would leave the merge to the project's setting. The offer ends its signal
 * once it has an answer, which stops the one still out.
 */
export async function readHeardFirst(
  models: EventScreenModels,
  readers: MergeReaders,
  taskId: string,
  input: MergeFacts,
  signal: AbortSignal,
): ReturnType<typeof readMergeQuestion> {
  const ask = (directions: MergeDirection[]) =>
    readMergeQuestion(models, readers, taskId, { ...input, directions }, signal);
  const heard = input.directions.filter(heardFromPerson);
  if (heard.length === input.directions.length) return ask(input.directions);
  const words = await readers.words.read(input.directions, signal, taskId);
  // Words that got no reading may be a ban on every merge, so only the whole question may answer.
  const mayBanAll = input.directions.some((d) => !words[d.id] || words[d.id] === "bans-all");
  if (mayBanAll || !heard.some((d) => permitsMerging(words[d.id]))) return ask(input.directions);
  const whole = ask(input.directions);
  whole.catch(() => {});
  const own = await ask(heard);
  return own.choice === "none" || own.choice === "unsure" ? whole : own;
}
