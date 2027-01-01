import type { SentFile, SentPictures } from "@shared/attachments";
import type { ConversationRound, ConversationCard as RoundCard } from "@shared/conversation";
import * as m from "@shared/i18n/messages.generated";
import { type RefObject, useCallback, useMemo } from "react";
import {
  type Face,
  type GuessRoom,
  RowDraft,
  useRowGuesses,
  wrapped,
} from "../cards/fork_rowShapes";
import type { RowGuess } from "../design/core/fork_listedRows";

/**
 * The shape of a conversation's round before it is drawn, from its words
 * (docs/renderer.md, "The card mini-map"): the day and time above it, the
 * card it acted on, the captain's words in their bubble at the end and the
 * answer at the start, by the sizes conversation.css gives them.
 */

type MessageRound = Extract<ConversationRound, { kind: "message" }>;
/** What Everything draws under one key: a round, or a call's turn. */
type Drawn = { id: string; at: number } & (
  | { round: ConversationRound }
  | { parts: readonly MessageRound[] }
);
/** A round, and when the one above it was: the day and time above a round show where they change. */
type Row = { entry: Drawn; before: number | undefined };

const GAP = 8;
const BODY_LEADING = 1.55;
const XS = 11;
const SM = 12.5;
const BASE = 14;
/** The mark beside the first mate's words, and its gap. */
const MARK = 14 + GAP;
const TILE = 41;
const PICTURE = 60;
const FILE = 50;

const sameMinute = (a: number, b: number) => Math.floor(a / 60_000) === Math.floor(b / 60_000);
const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

class RoundDraft extends RowDraft {
  constructor(private readonly room: GuessRoom) {
    super();
  }
  private face = (size: number, letter = this.room.ui): Face => ({
    size,
    leading: size * BODY_LEADING,
    letter,
  });
  /** The gap the round stands between its parts. */
  private part() {
    if (this.top > 0) this.top += GAP;
  }

  when(row: Row) {
    const { at } = row.entry;
    if (!(at > 0)) return;
    const newDay = row.before === undefined || !sameDay(row.before, at);
    if (newDay) {
      const words = this.face(SM);
      this.top += GAP;
      this.edge(0, this.room.width, 1, "line");
      this.top += words.leading + GAP;
    }
    if (!newDay && row.before !== undefined && sameMinute(row.before, at)) return;
    this.part();
    const time = this.face(XS, this.room.mono);
    const width = 7 * time.size * time.letter;
    this.words([width], time, "quiet", (this.room.width - width) / 2);
  }

  tiles(cards: readonly Pick<RoundCard, "title" | "taskKey">[], start: number) {
    if (cards.length === 0) return;
    this.part();
    const room = this.room.width - start;
    let at = 0;
    for (const card of cards) {
      const title = card.title.length * SM * this.room.ui;
      const key = card.taskKey ? GAP + card.taskKey.length * XS * this.room.mono : 0;
      const badge = 70;
      const width = Math.min(room, 26 + badge + GAP + title + key);
      if (at > 0 && at + width > room) {
        at = 0;
        this.top += TILE + GAP;
      }
      const left = start + at;
      const middle = this.top + (TILE - SM * BODY_LEADING) / 2;
      this.edge(left, width, TILE, "line");
      this.fill(left + 13, badge, 23, "raised", this.top + (TILE - 23) / 2);
      this.line(
        left + 13 + badge + GAP,
        Math.min(title, width - 26 - badge - GAP),
        SM * BODY_LEADING,
        "strong",
        middle,
      );
      at += width + GAP;
    }
    this.top += TILE;
  }

  you(
    words: string,
    sent: SentPictures | undefined,
    files: readonly SentFile[] | undefined,
    replaces?: string,
  ) {
    this.part();
    const face = this.face(SM);
    const most = this.room.width * 0.82;
    const pictures = sent?.pictures.length ?? 0;
    const lines =
      words.trim() || !(pictures || files?.length)
        ? wrapped(words.trim() || m.shellLastTurnPictureOnly(), face, most - 20)
        : [];
    const beside = Math.max(pictures * 100, (files?.length ?? 0) * 160);
    const wide = Math.min(most, Math.max(...lines, beside, 0) + 20);
    const tall =
      6 +
      lines.length * face.leading +
      (pictures ? 4 + PICTURE : 0) +
      (files?.length ? 4 + FILE : 0);
    const start = this.room.width - wide;
    const top = this.top;
    this.fill(start, wide, tall, "bubble");
    this.top += 3;
    this.words(lines, face, "strong", start + 10);
    for (let at = 0; at < pictures; at++)
      this.picture(start + 10 + at * 100, Math.min(92, wide - 20), PICTURE, "quiet", this.top + 4);
    this.top = top + tall;
    if (replaces !== undefined) this.top += GAP - 4 + XS * BODY_LEADING;
  }

  mate(words: string) {
    this.part();
    const face = this.face(BASE);
    this.edge(0, 14, 14, "accent", this.top + (face.leading - 14) / 2);
    this.words(wrapped(words, face, this.room.width * 0.92 - MARK), face, "strong", MARK);
  }
}

function guessRow(row: Row, room: GuessRoom): RowGuess {
  const draft = new RoundDraft(room);
  draft.when(row);
  const { entry } = row;
  if ("parts" in entry) {
    const said = entry.parts.filter((part) => !part.takenBack);
    const parts = said.length > 0 ? said : entry.parts;
    draft.you(
      parts.map((part) => part.words ?? part.you).join(" "),
      entry.parts.findLast((part) => part.sent)?.sent,
      entry.parts.findLast((part) => part.files)?.files,
    );
    for (const part of parts) if (part.reply) draft.mate(part.reply.words ?? part.reply.text);
    return draft.done();
  }
  const { round } = entry;
  if (round.kind !== "message") draft.tiles([round.card], 0);
  if (round.kind === "choice") {
    draft.you(m.shellConversationChose({ label: round.label }), round.sent, round.files);
    return draft.done();
  }
  draft.you(
    round.words ?? round.you,
    round.sent,
    round.files,
    round.kind === "message" ? round.replaces : undefined,
  );
  const answer = round.kind === "reply" ? round.answer?.text : undefined;
  const reply = round.reply;
  if (answer !== undefined) draft.mate(answer);
  else if (reply) draft.mate(reply.words ?? reply.text);
  draft.tiles(round.cards ?? [], MARK);
  return draft.done();
}

const rowByRound = new WeakMap<ConversationRound, Row>();

/** A round's row, the same object while the round and the time above it stay, so its guess holds across reads. */
function rowOf(entry: Drawn, before: number | undefined): Row {
  if (!("round" in entry)) return { entry, before };
  const was = rowByRound.get(entry.round);
  if (was && was.before === before) return was;
  const row = { entry, before };
  rowByRound.set(entry.round, row);
  return row;
}

/** Guesses the rounds `shown`, oldest first, into the heights their list reads. */
export function useRoundGuesses(
  body: RefObject<HTMLElement | null>,
  shown: readonly Drawn[],
  heights: Map<string, number>,
): void {
  const rows = useMemo(
    () => new Map(shown.map((entry, at) => [entry.id, rowOf(entry, shown[at - 1]?.at)])),
    [shown],
  );
  const row = useCallback((key: string) => rows.get(key), [rows]);
  useRowGuesses(body, heights, row, guessRow);
}
