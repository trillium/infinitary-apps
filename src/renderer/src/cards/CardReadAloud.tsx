import type { CardMessage } from "@shared/cards";
import { currentLanguage } from "@shared/i18n/current";
import { formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { useCallback, useEffect, useRef } from "react";
import { useCommandKeys } from "../app/keyHints";
import { useShellStore } from "../app/store";
import { Button, IconButton, MicroLabel } from "../design";
import { controllerOf } from "../plugins/frames/frameFocus";
import { shownText } from "./CardThread";
import {
  cardReadingEvent,
  cycleCardReadingSpeed,
  jumpToBodyLine,
  prepareCardSpeech,
  startCardReading,
  stepCardReading,
  stopCardReading,
  toggleCardReading,
  useCardReading,
} from "./cardReader";
import { cardLines, type ReadChoice, threadLines } from "./cardReading";
import { THREAD_WHO_LABELS } from "./threadWords";

/**
 * Reading a card aloud on the Mac (docs/card-authoring.md, "Reading a card aloud"): the speaker in the card's head,
 * the strip in the sound strip's place, and what stops a reading. The rules are `cardReading.ts`'s, the speech
 * `cardReader.ts`'s.
 */

const ICON = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

/** Whether `card` is being read now, paused included. */
export function useReadingCard(card: string): boolean {
  return useCardReading((s) => s.reading.phase !== "idle" && s.reading.card === card);
}

/** 1, 1.25, 1.5 and 2, each with the multiplication sign, as the phone's strip shows them. */
function rate(speed: number): string {
  return `${formatNumber(speed)}×`;
}

/**
 * What one card hands the reader, and what stops its reading: it leaving the front or closing, a press of one of its
 * choices, a revision, and Read cards aloud turned off. `offered` says whether the card shows its speaker at all.
 */
export function useCardReadAloud({
  cardId,
  active,
  title,
  bodyElement,
  showThread,
  messages,
  choices,
  revision,
}: {
  cardId: string;
  active: boolean;
  title: string;
  bodyElement: React.RefObject<HTMLDivElement | null>;
  showThread: boolean;
  messages: readonly CardMessage[];
  choices: readonly ReadChoice[];
  /** Changes when the card shows a new version: a reading of the version before stops. */
  revision: string;
}): { offered: boolean; start: () => void } {
  const enabled = useShellStore((s) => s.readCardsAloud);
  const pressed = useShellStore((s) => s.pendingCardActions[cardId] !== undefined);
  const readingBody = useCardReading(
    (s) => s.reading.phase !== "idle" && s.reading.card === cardId && s.body,
  );
  const latest = useRef({ active, title, showThread, messages, choices });
  latest.current = { active, title, showThread, messages, choices };

  // Turned on with a card already drawn, no body draws again to get the voices ready (`cardBodyDrawn`).
  const wasEnabled = useRef(enabled);
  useEffect(() => {
    if (enabled && !wasEnabled.current) prepareCardSpeech();
    wasEnabled.current = enabled;
    if (!enabled) cardReadingEvent({ kind: "switched-off" });
  }, [enabled]);
  // Leaving the front ends it as closing does: another card in front, put aside, or gone.
  useEffect(() => {
    if (!active) cardReadingEvent({ kind: "closed", card: cardId });
    return () => cardReadingEvent({ kind: "closed", card: cardId });
  }, [active, cardId]);
  useEffect(() => {
    if (pressed) cardReadingEvent({ kind: "answered", card: cardId });
  }, [pressed, cardId]);
  const seen = useRef(revision);
  useEffect(() => {
    if (seen.current === revision) return;
    seen.current = revision;
    cardReadingEvent({ kind: "revised", card: cardId });
  }, [revision, cardId]);
  // Only while its body is read does a click on a body line come back to jump the reading (`setReading`).
  useEffect(() => {
    const frame = bodyElement.current?.querySelector("iframe");
    const controller = frame ? controllerOf(frame) : null;
    controller?.setReading(readingBody);
    return () => controller?.setReading(false);
  }, [readingBody, bodyElement]);

  const start = useCallback(() => {
    const now = latest.current;
    if (now.showThread) {
      const lines = threadLines(
        now.title,
        now.messages.map((message) => ({
          who: THREAD_WHO_LABELS[message.who],
          words: shownText(message),
        })),
      );
      startCardReading(cardId, lines, { body: false, language: currentLanguage(), enabled });
      return;
    }
    const frame = bodyElement.current?.querySelector("iframe");
    const controller = frame ? controllerOf(frame) : null;
    void (controller ? controller.readLines() : Promise.resolve(undefined)).then((read) => {
      // The card may have left the front, or reading been turned off, while the body answered.
      if (!useShellStore.getState().readCardsAloud || !latest.current.active) return;
      const lines = cardLines(latest.current.title, read?.lines ?? [], latest.current.choices);
      startCardReading(cardId, lines, {
        body: read !== undefined,
        language: read?.language || currentLanguage(),
        enabled: true,
      });
    });
  }, [cardId, bodyElement, enabled]);

  return { offered: enabled, start };
}

/**
 * A card's body, or its thread in the body's place, has drawn: with Read cards aloud on, the voices are asked for
 * now. Asked for as the card mounted, the system's loading of them held a Mac's first card body back by about a
 * second.
 */
export function cardBodyDrawn(): void {
  if (useShellStore.getState().readCardsAloud) prepareCardSpeech();
}

/** A click on a line of a card's body while that card is read: the reading jumps there. */
export function useReadJump(cardId: string): (line: number) => void {
  return useCallback((line: number) => jumpToBodyLine(cardId, line), [cardId]);
}

/**
 * The speaker in the card's head: Read aloud, or Stop reading while this card reads. ⌥⌘R presses the shown card's
 * (`cards.read-aloud`).
 */
export function ReadAloudButton({ cardId, onStart }: { cardId: string; onStart: () => void }) {
  const reading = useReadingCard(cardId);
  const keys = useCommandKeys("cards.read-aloud");
  return (
    <IconButton
      label={reading ? m.cardReadAloudStop() : m.cardReadAloud()}
      keys={keys.keys}
      aria-keyshortcuts={keys["aria-keyshortcuts"]}
      data-key-command={keys["data-key-command"]}
      data-card-read-aloud={cardId}
      aria-pressed={reading}
      tone={reading ? "accent" : "neutral"}
      style={reading ? { background: "var(--accent-dim)" } : undefined}
      onClick={() => (reading ? stopCardReading() : onStart())}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" {...ICON} aria-hidden="true">
        <path d="M4 9v6h4l5 4V5L8 9H4z" />
        {reading ? (
          <path d="M17 9l4 6M21 9l-4 6" />
        ) : (
          <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />
        )}
      </svg>
    </IconButton>
  );
}

/**
 * The reading strip, in the sound strip's place between the body and the buttons, while this card is read: the line
 * count, then Pause or Play, Stop, a line back and forward, and the speed.
 */
export function CardReadingStrip({ cardId }: { cardId: string }) {
  const reading = useCardReading((s) => (s.reading.card === cardId ? s.reading : null));
  if (!reading || reading.phase === "idle") return null;
  const paused = reading.phase === "paused";
  const control = (
    label: string,
    id: string,
    path: React.ReactNode,
    run: () => void,
    disabled = false,
  ) => (
    <IconButton
      label={label}
      data-reading-control={id}
      size={28}
      disabled={disabled}
      onClick={run}
      style={{ flex: "none", color: "var(--fg-1)" }}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" {...ICON} aria-hidden="true">
        {path}
      </svg>
    </IconButton>
  );
  return (
    <div
      data-card-reading=""
      data-reading-state={reading.phase}
      style={{
        display: "flex",
        alignItems: "center",
        gap: "var(--space-3)",
        minWidth: 0,
        fontSize: "var(--text-xs)",
      }}
    >
      <MicroLabel style={{ flexShrink: 0 }}>{m.cardReadAloudWord()}</MicroLabel>
      <span
        data-reading-lines=""
        style={{
          flex: "1 1 auto",
          minWidth: 0,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
          color: "var(--fg-2)",
        }}
      >
        {m.cardReadAloudLines({
          current: formatNumber(reading.index + 1),
          count: formatNumber(reading.lines.length),
        })}
      </span>
      {control(
        paused ? m.uiPictureViewerPlay() : m.uiPictureViewerPause(),
        "toggle",
        paused ? <path d="M7 5l12 7-12 7z" fill="currentColor" /> : <path d="M8 5v14M16 5v14" />,
        toggleCardReading,
      )}
      {control(
        m.cardReadAloudStop(),
        "stop",
        <rect x="6" y="6" width="12" height="12" rx="1" fill="currentColor" />,
        stopCardReading,
      )}
      {control(
        m.cardReadAloudPrevious(),
        "previous",
        <path d="M18 6l-8 6 8 6zM6 6v12" />,
        () => stepCardReading(-1),
        reading.index === 0,
      )}
      {control(
        m.cardReadAloudNext(),
        "next",
        <path d="M6 6l8 6-8 6zM18 6v12" />,
        () => stepCardReading(1),
        reading.index + 1 >= reading.lines.length,
      )}
      <Button
        variant="ghost"
        size="sm"
        data-reading-speed=""
        aria-label={m.cardReadAloudSpeed({ rate: rate(reading.speed) })}
        onClick={cycleCardReadingSpeed}
        style={{ fontFamily: "var(--font-mono)", color: "var(--fg-1)" }}
      >
        {rate(reading.speed)}
      </Button>
    </div>
  );
}
