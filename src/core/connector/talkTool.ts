/**
 * Words to the first mate and the wait for its reply (docs/connector.md,
 * "The tools"), shared by `talk_to_first_mate` and `screenshot` with words.
 */
import { answerIn, type LastTurnReply } from "@shared/lastTurn";

export type TalkHints = {
  card?: string;
  task?: string;
  project?: string;
  files?: unknown;
  images?: unknown;
};

type Turn = {
  you: string;
  words?: string;
  askId?: string;
  reply: LastTurnReply | null;
} | null;

type Shown = { id: string; offerId?: string; author?: string };

/** What talking reaches of the connector for one caller. */
export type TalkReach<C extends Shown> = {
  /** The caller's open cards. */
  cards: () => Promise<C[]>;
  /** The newest round of the first mate's conversation, as `inf:conversation:last-turn` answers it. */
  lastTurn: () => Promise<unknown>;
  say: (words: string, hints: TalkHints) => Promise<void>;
  now: () => number;
  row: (card: C) => Record<string, unknown>;
};

/** Says words to the first mate and waits up to `seconds` for its reply line and any new card. */
export async function talkAndWait<C extends Shown>(
  reach: TalkReach<C>,
  input: TalkHints & { words: string },
  seconds: number,
): Promise<Record<string, unknown>> {
  const before = new Map((await reach.cards()).map((one) => [one.id, one.offerId]));
  const lastTurn = async () => (await reach.lastTurn()) as Turn;
  // inf:converse answers only ok, so the message's id is the newest round's askId once the
  // round carrying these words appears; the round before this send is the one to tell apart.
  const prior = (await lastTurn())?.askId;
  await reach.say(input.words, input);
  const deadline = reach.now() + seconds * 1000;
  // With files, `you` holds the words plus an [attached ...] line; `words` is what was typed.
  const mine = (turn: Turn) =>
    turn !== null &&
    turn.askId !== undefined &&
    turn.askId !== prior &&
    (turn.words ?? turn.you).trim() === input.words.trim();
  let last: Turn = null;
  for (;;) {
    last = await lastTurn();
    if ((mine(last) && answerIn(last?.reply)) || reach.now() >= deadline) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const reply = mine(last) ? answerIn(last?.reply) : null;
  const messageId = mine(last) ? last?.askId : undefined;
  const shown = (await reach.cards()).filter(
    (one) => one.author === "firstmate" && before.get(one.id) !== one.offerId,
  );
  // i18n-exempt: answered to the connected program, never shown to a person
  return {
    sent: "yes",
    ...(messageId ? { message: messageId } : {}),
    reply: reply ? (reply.words ?? reply.text) : `none yet after ${seconds} s`,
    ...(reply?.problem ? { problem: true } : {}),
    cards: shown.map((one) => reach.row(one)),
  };
}
