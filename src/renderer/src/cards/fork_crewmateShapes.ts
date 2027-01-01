import type { CrewLine } from "@shared/crewTranscript";
import { type RefObject, useCallback, useMemo, useState } from "react";
import {
  type Face,
  type GuessRoom,
  RowDraft,
  type RowGuess,
  useRowGuesses,
  wrapped,
} from "./fork_rowShapes";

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
const PARAGRAPH_GAP = 8;

function guessLine(line: CrewLine, room: GuessRoom): RowGuess {
  const draft = new RowDraft();
  const width = room.width - INDENT;
  const mono: Face = { size: SM, leading: MONO_LINE, letter: room.mono };
  const said: Face = { size: BASE, leading: BASE * 1.55, letter: room.ui };
  const note: Face = { size: SM, leading: SM * 1.55, letter: room.ui };
  const mark = () => draft.add(0, 7, 7, 1, "quiet", draft.top + (MONO_LINE - 7) / 2);
  const mine = ["said", "sent", "brief", "tool"].includes(line.kind);
  draft.top = mine ? 8 : 2;
  mark();
  switch (line.kind) {
    case "said": {
      // A blank line starts a paragraph, a margin under the last one.
      line.text
        .trim()
        .split(/\n\s*\n/)
        .forEach((paragraph, index) => {
          if (index > 0) draft.top += PARAGRAPH_GAP;
          draft.words(wrapped(paragraph, said, width), said, "strong", INDENT);
        });
      break;
    }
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
      draft.add(INDENT, width, tall, 2, "line", top);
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

/** The guesses for a transcript's `lines`, and the heights its rows are measured into, which live as long as the tab. */
export function useLineGuesses(
  log: RefObject<HTMLElement | null>,
  lines: readonly CrewLine[],
  least: number,
) {
  const rows = useMemo(() => new Map(lines.map((line) => [line.id, line])), [lines]);
  const row = useCallback((key: string) => rows.get(key), [rows]);
  const [measured] = useState(() => new Map<string, number>());
  return { ...useRowGuesses(log, least, row, guessLine), measured };
}
