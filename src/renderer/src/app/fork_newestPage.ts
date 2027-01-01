import { type ConversationPage, sentAsMessage } from "@shared/conversation";
import type { ConversationLoaded } from "./conversationVisit";
import type { ConversationEntry } from "./stack";

/**
 * The conversation's newest rounds as the window last read them, so it opens
 * with them drawn and reads what changed after (docs/composer.md, "The
 * conversation"). The strip above the message box reads them again after
 * every message, reply and card, so they are there before the conversation is
 * opened. One page alone is kept: two read at different times could leave out
 * the rounds between them.
 */
let newest: { focus: string | null; page: ConversationPage } | null = null;

export function keepNewestPage(focus: string | null, page: ConversationPage): void {
  newest = { focus, page };
}

/**
 * What the conversation opens with under `focus`, or null when the page kept
 * was read for another or lacks the round `entry` opens at, which an open
 * lands on once. It asks for no older page until its own read says whether
 * there is one.
 */
export function openingRounds(
  focus: string | null,
  entry: Pick<ConversationEntry, "round" | "at">,
): ConversationLoaded | null {
  if (newest?.focus !== focus) return null;
  const { rounds } = newest.page;
  const lands =
    entry.round !== undefined
      ? rounds.some((round) => round.id === entry.round)
      : entry.at !== "older" || rounds.filter(sentAsMessage).length > 1;
  return lands && rounds.length > 0 ? { rounds, more: false, fallback: false, focus } : null;
}
