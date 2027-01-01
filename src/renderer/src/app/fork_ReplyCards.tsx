import type { ConversationCard as RoundCard } from "@shared/conversation";
import type { ComponentType } from "react";

/**
 * The cards the first mate showed, revised, closed or answered while it
 * answered the message above, under that reply: each is the card's door, as
 * the tiles of the captain's own acts are, drawn by the same `tile`.
 */
export function ReplyCards({
  cards,
  tile: Tile,
  onOpen,
}: {
  cards: readonly RoundCard[] | undefined;
  tile: ComponentType<{ card: RoundCard; onOpen: (cardId: string) => void }>;
  onOpen: (cardId: string) => void;
}) {
  if (!cards?.length) return null;
  return (
    <div className="conversation-reply-cards" data-conversation-reply-cards="">
      {cards.map((card) => (
        <Tile key={card.id} card={card} onOpen={onOpen} />
      ))}
    </div>
  );
}
