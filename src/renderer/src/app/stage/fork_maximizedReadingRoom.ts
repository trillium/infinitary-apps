import { type RefObject, useRef } from "react";
import { useCallStore } from "../../call/callController";
import type { StackEntry } from "../stack";
import { useShellStore } from "../store";
import { givesBarsRoom, useReadingRoom } from "./fork_readingRoom";

// Its own file: the call controller it reads imports much of the app, which fork_readingRoom's other readers must not pull in.

/**
 * `useReadingRoom` for the stage's shown card (stage/CardLayer.tsx): on while the card is maximized, cards room is on
 * and it is a card whose body scrolls. `drawn` is the shown entry's drawing at rest, `finding` Find being open.
 */
export function useMaximizedReadingRoom(
  shell: RefObject<HTMLElement | null>,
  card: StackEntry | undefined,
  maximized: boolean,
  drawn: boolean,
  finding: boolean,
  settle: () => void,
): void {
  const cardsRoom = useShellStore((s) => s.cardsRoom);
  const cardId = card?.id;
  const actionError = useShellStore((s) => (cardId ? s.cardActionErrors[cardId] : undefined));
  // The top bar holds an open microphone's Mute and End while a card is maximized (docs/live-voice.md).
  const onCall = useCallStore((s) => s.state === "connecting" || s.state === "live");
  const reading = `${cardId}:${card?.recordView ?? ""}`;
  // Drawn once is enough: a task record maximized after it opened never reports a drawing at its new width.
  const drawnReading = useRef<string | null>(null);
  if (drawn) drawnReading.current = reading;
  useReadingRoom(shell, {
    on: cardsRoom && maximized && givesBarsRoom(card),
    card: reading,
    ready: drawnReading.current === reading,
    hold: finding || actionError !== undefined || onCall,
    settle,
  });
}
