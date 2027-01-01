import { isCardOverlayPage } from "../overlay/overlayPage";
import { forgetConversationVisit } from "./conversationVisit";
import {
  type ConversationEntry,
  conversationShown,
  heldEntryId,
  isHeldEntry,
  sideBySide,
  stackEntry,
  stackOf,
} from "./stack";
import { conversationOnScreen } from "./stage/viewColumns";
import type { ShellGet, ShellSet, ShellState } from "./store";

/** The stage as a message left the box: what came forward since is read against it. */
type StageAsSent = Pick<
  ShellState,
  | "cards"
  | "cardIndex"
  | "heldBackCardIds"
  | "records"
  | "conversation"
  | "viewBand"
  | "listOpen"
  | "cardFocusRequest"
>;

/**
 * The conversation a sent message leaves when something was pointed at while
 * the message was on its way (docs/composer.md, "The conversation"). The core
 * starts the turn before its answer to the send reaches the window, so what
 * the first mate shows can be on the stage first, and a conversation opening
 * then would cover it. It ends as it does in the other order: a past card, a
 * task's tab or a panel's card stays in front of the conversation (`opened`),
 * and an open card pointed at leaves none (null). Undefined when nothing was
 * pointed at, so the message opens the conversation.
 */
function conversationBehind(
  before: StageAsSent,
  now: StageAsSent & Pick<ShellState, "cardFocusTarget">,
  sent: Pick<ConversationEntry, "sent" | "answering">,
): ConversationEntry | null | undefined {
  const front = stackEntry(now);
  if (!front) return undefined;
  const joined = conversationShown(before) ? before.conversation : null;
  if (isHeldEntry(front)) {
    const held = now.records.find((record) => heldEntryId(record) === front.id);
    // An entry already open can take the stage because the shown card left it,
    // and a panel can revise its shown card: neither was pointed at.
    if (!held || before.records.includes(held)) return undefined;
    if (!joined && stackEntry(before)?.id === front.id) return undefined;
    return {
      ...sent,
      ...(!joined || joined.brought ? { brought: true } : {}),
      opened: front.id,
      listOpen: before.listOpen,
    };
  }
  const pointedAt =
    now.cardFocusRequest !== before.cardFocusRequest && now.cardFocusTarget === front.id;
  // Side by side the conversation has its own column and covers no card.
  return pointedAt && !sideBySide(now) ? null : undefined;
}

/**
 * Talking to the first mate brings the conversation up, while Appearance's
 * switch is on (docs/composer.md, "The conversation"). Called only for a
 * message the core took, sent from the stage as `before` holds it: it opens at
 * the message (`showSentMessage`), or behind what was pointed at since
 * (`conversationBehind`). The card overlay always shows the stack
 * (docs/card-overlay.md).
 */
export function bringUpConversation(get: ShellGet, set: ShellSet, before: StageAsSent): void {
  const now = get();
  if (isCardOverlayPage() || !now.sendOpensConversation) return;
  const sentAt = now.lastTurn?.sentAt;
  // On screen already, the message joins it and covers nothing.
  const conversation = conversationOnScreen(now)
    ? undefined
    : conversationBehind(before, now, {
        sent: true,
        ...(sentAt === undefined ? {} : { answering: sentAt }),
      });
  if (conversation === undefined) {
    now.showSentMessage(sentAt, stackOf(before).length === 0);
    return;
  }
  if (!conversationShown(before)) forgetConversationVisit();
  set({ conversation });
}
