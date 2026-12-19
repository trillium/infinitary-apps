import type { Position } from "./types/Position";
import type { Range, RangeOffsets } from "./types/Range";

/** The part of Cursorless's TextDocument the hat allocator reads. */
export interface TextDocument {
  readonly languageId: string;
  getText(range?: Range): string;
  offsetAt(position: Position): number;
  positionAt(offset: number): Position;
}

/** The part of a selection the allocator reads: where the cursor is. */
export interface Selection {
  readonly active: Position;
}

/** The part of Cursorless's TextEditor the hat allocator reads. */
export interface TextEditor {
  readonly id: string;
  readonly document: TextDocument;
  readonly visibleRanges: Range[];
  readonly selections: Selection[];
}

/** A token within a text editor. */
export interface Token {
  editor: TextEditor;
  range: Range;
  offsets: RangeOffsets;
  text: string;
}

/** The part of Cursorless's IDE the tokenizer reads: the word separators setting. */
export interface IDE {
  configuration: {
    getOwnConfiguration(
      path: "wordSeparators",
      scope?: { languageId: string },
    ): string[];
  };
}

export type { HatStyleName } from "./ide/hatStyles.types";
import type { HatStyleName } from "./ide/hatStyles.types";

export interface TokenHat {
  hatStyle: HatStyleName;
  grapheme: string;
  token: Token;
  hatRange: Range;
}

export interface HatStyleInfo {
  penalty: number;
}

export type HatStyleMap = Record<HatStyleName, HatStyleInfo>;
