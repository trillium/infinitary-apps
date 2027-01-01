import { type ConversationRound, sentAsMessage } from "@shared/conversation";
import type { ConversationLoaded } from "./conversationVisit";
import { conversationFocus } from "./projectFocus";
import type { ConversationEntry } from "./stack";
import { useShellStore } from "./store";

/**
 * The conversation's newest rounds as the window last read them, so it opens
 * with them drawn and reads what changed after (docs/composer.md, "The
 * conversation"). The strip above the message box reads them again after
 * every message, reply and card, so they are there before the conversation is
 * opened. They are kept with the project focus they were read for, which the
 * strip's page does not name: the store takes a page in only while that focus holds.
 */
let newest: { focus: string | null; rounds: readonly ConversationRound[] } | null = null;
useShellStore.subscribe(({ stripPage }, was) => {
  if (stripPage && stripPage !== was.stripPage)
    newest = { focus: conversationFocus(), rounds: stripPage.rounds };
});

/**
 * What the conversation opens with under `focus`, or null when the rounds
 * kept were read for another or lack the one `entry` opens at, which an open
 * lands on once. It asks for no older page until its own read says whether
 * there is one.
 */
export function openingRounds(
  focus: string | null,
  entry: Pick<ConversationEntry, "round" | "at">,
): ConversationLoaded | null {
  if (newest?.focus !== focus) return null;
  const { rounds } = newest;
  const lands =
    entry.round !== undefined
      ? rounds.some((round) => round.id === entry.round)
      : entry.at !== "older" || rounds.filter(sentAsMessage).length > 1;
  if (!lands || rounds.length === 0) return null;
  return { rounds: [...rounds], more: false, fallback: false, focus };
}
