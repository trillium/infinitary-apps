import type { CrewLine } from "@shared/crewTranscript";
import { type RefObject, useCallback, useMemo, useState } from "react";
import { type RowGuess, RowHeights } from "../design/core/fork_listedRows";
import { type Face, type GuessRoom, RowDraft, useRowGuesses, wrapped } from "./fork_rowShapes";
import { readSaid, type SaidBlock, type SaidInline } from "./saidMarks";

/**
 * The shape of a crewmate's transcript line before it is drawn, from its
 * words (docs/renderer.md, "The card mini-map"), by the sizes crewmate.css
 * gives it, with its folds closed as they start.
 */

const SM = 12.5;
const BASE = 14;
/** The mark's column and its gap, before every line's words. */
const INDENT = 24;
const MONO_LINE = SM * 1.6;

const plain = (parts: readonly SaidInline[]): string =>
  parts.map((part) => (part.kind === "bold" ? plain(part.parts) : part.text)).join("");

/** A crewmate's own words as SaidText draws their marks, `gap` px between two blocks. */
function layBlocks(
  draft: RowDraft,
  blocks: readonly SaidBlock[],
  start: number,
  width: number,
  room: GuessRoom,
  gap: number,
): void {
  const said: Face = { size: BASE, leading: BASE * 1.55, letter: room.ui };
  const code: Face = { size: SM, leading: SM * 1.5, letter: room.mono };
  blocks.forEach((block, index) => {
    if (index > 0) draft.top += gap;
    if (block.kind === "list") {
      block.items.forEach((item, at) => {
        if (at > 0) draft.top += 4;
        draft.fill(start + 4, 4, 4, "quiet", draft.top + said.leading / 2 - 2);
        layBlocks(draft, item.blocks, start + 16, width - 16, room, 4);
      });
    } else if (block.kind === "code") {
      const lines = wrapped(block.text, code, width - 24);
      draft.edge(start, width, lines.length * code.leading + 16, "line");
      draft.top += 8;
      draft.words(lines, code, "quiet", start + 12);
      draft.top += 8;
    } else draft.words(wrapped(plain(block.parts), said, width), said, "strong", start);
  });
}

function guessLine(line: CrewLine, room: GuessRoom): RowGuess {
  const draft = new RowDraft();
  const width = room.width - INDENT;
  const mono: Face = { size: SM, leading: MONO_LINE, letter: room.mono };
  const note: Face = { size: SM, leading: SM * 1.55, letter: room.ui };
  const mark = () => draft.fill(0, 7, 7, "quiet", draft.top + (MONO_LINE - 7) / 2);
  const mine = ["said", "sent", "brief", "tool"].includes(line.kind);
  draft.top = mine ? 8 : 2;
  mark();
  switch (line.kind) {
    case "said":
      layBlocks(draft, readSaid(line.text), INDENT, width, room, 8);
      break;
    case "tool": {
      const call = `${line.name}${line.target && `(${line.target})`} ${line.reading}`.trimEnd();
      draft.words(wrapped(call, mono, width), mono, "strong", INDENT);
      draft.top += 2;
      const shown = (line.result?.preview.length ?? 10) * SM * room.mono;
      draft.words([Math.min(width, shown)], mono, "quiet", INDENT);
      break;
    }
    case "sent": {
      const text = line.from === "captain" ? (line.words ?? line.text) : line.text.split("\n")[0];
      draft.words(wrapped(text ?? "", mono, width), mono, "strong", INDENT);
      break;
    }
    case "plan":
    case "report":
    case "card":
    case "change": {
      const title =
        line.kind === "report" ? line.summary : line.kind === "plan" ? line.text : line.title;
      const top = draft.top + 4;
      const lines = title ? wrapped(title, note, width - 26) : [];
      const items = line.kind === "plan" ? line.items : [];
      const tall =
        18 +
        note.leading * (1 + lines.length + items.length) +
        (lines.length ? 2 : 0) +
        (items.length ? 4 + 2 * (items.length - 1) : 0);
      draft.edge(INDENT, width, tall, "line", top);
      draft.top = top + 9;
      draft.words([60], note, "quiet", INDENT + 13);
      if (lines.length) draft.top += 2;
      draft.words(lines, note, "strong", INDENT + 13);
      if (items.length) draft.top += 2;
      for (const item of items) {
        draft.top += 2;
        draft.words(
          [Math.min(width - 50, item.label.length * SM * room.ui)],
          note,
          "quiet",
          INDENT + 33,
        );
      }
      draft.top = top + tall + 4;
      break;
    }
    case "failed":
      draft.words(wrapped(line.text, { ...mono, letter: room.ui }, width), mono, "quiet", INDENT);
      break;
    default:
      draft.words([line.kind === "brief" ? 90 : 160], mono, "quiet", INDENT);
  }
  return draft.done();
}

/** The heights of a transcript's `lines`, guessed until each is measured, which live as long as the tab. */
export function useLineGuesses(
  log: RefObject<HTMLElement | null>,
  lines: readonly CrewLine[],
): RowHeights {
  const rows = useMemo(() => new Map(lines.map((line) => [line.id, line])), [lines]);
  const row = useCallback((key: string) => rows.get(key), [rows]);
  const [heights] = useState(() => new RowHeights());
  useRowGuesses(log, heights, row, guessLine);
  return heights;
}
