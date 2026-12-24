import type { StripPage } from "@shared/conversation";
import { answerIn } from "@shared/lastTurn";
import { type ConversationEntry, stackOf } from "./stack";
import { conversationOnScreen } from "./stage/viewColumns";
import type { ShellGet, ShellSet, ShellState } from "./store";

/**
 * The card a sent message's answer brings in front of the conversation
 * (docs/composer.md, "The conversation"): once the round of the message
 * sent at `sentAt` holds its reply, the first card its turn showed, revised
 * or answered in a thread that is on the stack. Null once the reply came
 * and the turn acted on no card; undefined until then, and while none of
 * the cards it acted on is on the stack.
 *
 * The reply line comes at the turn's end, so the answer is read once the
 * whole turn is known, never from the first card a turn still at work
 * showed. A card the turn showed can reach the stack after its reply line,
 * once its author's first close-out lands, so a card not on the stack yet
 * is waited for; one the turn closed never comes.
 */
export function answerCard(
  sentAt: number,
  page: StripPage | null,
  stack: readonly { id: string }[],
): string | null | undefined {
  const round = page?.rounds.find((read) => read.kind === "message" && read.at === sentAt);
  if (round?.kind !== "message" || !answerIn(round.reply)) return undefined;
  if (!round.cards?.length) return null;
  const onStack = new Set(stack.map((entry) => entry.id));
  return round.cards.find((card) => onStack.has(card.id))?.id;
}

/**
 * Brings a sent message's answer card in front of the conversation once its
 * turn ends (`answerCard`), then forgets the message, so it happens once.
 * Only while the conversation is on screen with nothing opened in front of
 * it: a card the captain opened from it, or the conversation closed,
 * outranks the answer. The card shows as one arriving does, and the message
 * box keeps the keyboard.
 */
export function followAnswerCards(
  get: ShellGet,
  set: ShellSet,
  subscribe: (listener: (state: ShellState, previous: ShellState) => void) => () => void,
): () => void {
  return subscribe((state, previous) => {
    const entry = state.conversation;
    if (entry?.answering === undefined) return;
    // The answer changes only with the page, the stack or the entry; every
    // keystroke in the box also passes here.
    if (
      entry === previous.conversation &&
      state.stripPage === previous.stripPage &&
      state.cards === previous.cards &&
      state.heldBackCardIds === previous.heldBackCardIds &&
      state.records === previous.records
    )
      return;
    const card = answerCard(entry.answering, state.stripPage, stackOf(state));
    if (card === undefined) return;
    const { answering: _answered, ...rest } = entry;
    set({ conversation: rest });
    if (card !== null && rest.opened === undefined && conversationOnScreen(get()))
      get().openCardFromConversation(card, false);
  });
}

/**
 * Whether `after` is `before` with only its awaited answer spent: the same
 * open, which the conversation does not land again.
 */
export function answerCame(before: ConversationEntry, after: ConversationEntry): boolean {
  return (
    before.answering !== undefined &&
    after.answering === undefined &&
    before.at === after.at &&
    before.round === after.round &&
    before.view === after.view &&
    before.opened === after.opened &&
    before.listOpen === after.listOpen &&
    before.sent === after.sent &&
    before.brought === after.brought
  );
}
