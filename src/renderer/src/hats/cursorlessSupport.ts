import * as m from "@shared/i18n/messages.generated";
import type { ActionType } from "../cursorless/lib-common/index";

/**
 * What the window answers of each Cursorless action (docs/hats.md, "The
 * cheatsheet"): one row for every action id, which three readers share so they
 * cannot drift apart. The window refuses an action whose row says `none` by
 * name before the engine runs (`refusalOf`, which `runCommandServerRequest`
 * and `WindowEditor`, for the actions it refuses by name, ask through
 * `ownRefusalOf` in the person's own Talon words), the cheatsheet page lists the rows
 * that work and the ones refused (`scripts/fork_cursorless-cheatsheet/page.ts`), and the browser test
 * `tests/browser/cursorless-cheatsheet.test.ts` runs each row against the
 * engine and expects its answer.
 *
 * - `any`: works on any text a hat names, the page's read-only words included, except that pre and post refuse on a card's read-only words (no cursor can sit there).
 * - `card`: acts on the card or task a hat sits in (Annotate, a window command), so it works on a card's words and says in words when the hat sits in no card.
 * - `box`: edits, so it works in a message box (`data-composer-field`) and, under `hatWrites` `every-box` (the default), in every text box of the window but a secret one; under `message-boxes` only a message box. A card's text box takes chuck, change, bring, swap and move under either answer and never a snippet.
 * - `none`: refused by name, with the row's words.
 */
export type ActionSupport =
  | { where: "any" | "box" | "card"; label: string; means?: string }
  | { where: "none"; label: string; words?: () => string };

/** Why Cursorless cannot do an action on the window's text, in words the hat status line shows and Talon prints. */
export const NOT_IN_WINDOW = (what: string) => m.hatsAnswerNotInWindow({ what });
export const ONE_SELECTION_WORDS = () => m.hatsAnswerOneSelection();

const none = (label: string, words?: () => string): ActionSupport => ({
  where: "none",
  label,
  ...(words ? { words } : {}),
});
const any = (label: string, means?: string): ActionSupport => ({
  where: "any",
  label,
  ...(means ? { means } : {}),
});
const card = (label: string, means?: string): ActionSupport => ({
  where: "card",
  label,
  ...(means ? { means } : {}),
});
const box = (label: string, means?: string): ActionSupport => ({
  where: "box",
  label,
  ...(means ? { means } : {}),
});

/** Every action id of Cursorless's command grammar; a new action in the vendored engine does not compile until it has a row. */
// i18n-exempt: Cursorless's own names for its actions, as its cheatsheet and Talon print them
export const ACTION_SUPPORT: Readonly<Record<ActionType, ActionSupport>> = {
  addSelection: none("Append", ONE_SELECTION_WORDS),
  addSelectionAfter: none("Append post", ONE_SELECTION_WORDS),
  addSelectionBefore: none("Append pre", ONE_SELECTION_WORDS),
  breakLine: box("Break"),
  clearAndSetSelection: box("Change"),
  copyToClipboard: any("Copy"),
  cutToClipboard: box("Carve"),
  decrement: box("Decrement"),
  deselect: any("Give"),
  editNewLineAfter: box("Pour"),
  editNewLineBefore: box("Drink"),
  "experimental.setInstanceReference": any("Instance reference"),
  extractVariable: none("Extract"),
  findInDocument: any("Scout"),
  findInWorkspace: any("Scout all", "Find the words in the Tasks panel"),
  flashTargets: any("Flash"),
  foldRegion: card("Fold", "Close its section or thread"),
  followLink: any("Follow", "Press link or button"),
  followLinkAside: card("Follow split", "Show its task's Browser tab beside the card"),
  gitAccept: none("Git accept"),
  gitRevert: none("Git revert"),
  gitStage: none("Git stage"),
  gitUnstage: none("Git unstage"),
  increment: box("Increment"),
  indentLine: none("Indent"),
  insertCopyAfter: box("Clone"),
  insertCopyBefore: box("Clone up"),
  insertEmptyLineAfter: box("Float"),
  insertEmptyLineBefore: box("Drop"),
  insertEmptyLinesAround: box("Puff"),
  joinLines: box("Join"),
  outdentLine: none("Dedent"),
  randomizeTargets: box("Shuffle"),
  remove: box("Chuck"),
  rename: none("Rename"),
  revealDefinition: card("Define", "Open its task"),
  revealTypeDefinition: card("Define type", "Show only its project's tasks"),
  reverseTargets: box("Reverse"),
  scrollToBottom: any("Bottom"),
  scrollToCenter: any("Center"),
  scrollToTop: any("Crown"),
  setSelection: any("Take"),
  setSelectionAfter: any("Post"),
  setSelectionBefore: any("Pre"),
  showDebugHover: card("Inspect", "Show the crewmate's work behind it"),
  showHover: card("Hover", "Show its label or full words"),
  showQuickFix: card("Quick fix", "Open the card's actions"),
  showReferences: card("References", "Point at its part in your next reply"),
  sortTargets: box("Sort"),
  toggleLineBreakpoint: none("Break point"),
  toggleLineComment: card("Comment", "Annotate it"),
  unfoldRegion: card("Unfold", "Open its section or thread"),
  "private.getTargets": any("Get targets"),
  "private.setKeyboardTarget": any("Keyboard target"),
  "private.showParseTree": none("Parse tree"),
  callAsFunction: box("Call"),
  editNew: box("Edit new"),
  executeCommand: any("Execute command"),
  generateSnippet: none("Snip make"),
  getText: any("Get text"),
  highlight: any("Highlight"),
  insertSnippet: box("Snip"),
  moveToTarget: box("Move"),
  pasteFromClipboard: box("Paste"),
  replace: box("Replace"),
  replaceWithTarget: box("Bring"),
  rewrapWithPairedDelimiter: box("Rewrap"),
  swapTargets: box("Swap"),
  wrapWithPairedDelimiter: box("Wrap"),
  wrapWithSnippet: box("Wrap with snippet"),
  parsed: any("Custom command"),
};

/**
 * The words the window answers an action that has no meaning on it, or null
 * when its row says it runs. `word` is the person's own Talon word for the
 * action (`ownRefusalOf`), which names it in place of the row's label.
 */
export function refusalOf(action: string | null, word?: string): string | null {
  if (action === null) return null;
  const row = (ACTION_SUPPORT as Readonly<Record<string, ActionSupport | undefined>>)[action];
  if (!row || row.where !== "none") return null;
  // A label is Cursorless's own word with a capital first letter, so a file that keeps that word answers the label exactly.
  const named = word ? word.charAt(0).toUpperCase() + word.slice(1) : row.label;
  return row.words?.() ?? NOT_IN_WINDOW(named);
}

/**
 * The other words of the grammar the window can run, by their reference id in
 * `lib-common/references`: only text scopes (a code scope finds text only on
 * a block of code, never in a message box or prose), and the modifiers, paired
 * delimiters, marks and ranges `tests/browser/cursorless-cheatsheet.test.ts`
 * runs to a result in a real page. The Cheatsheet lists exactly these; whitespace as a pair fails
 * in the engine there, so it is left off.
 */
export const WORKING_SCOPES = [
  "character",
  "word",
  "token",
  "identifier",
  "sentence",
  "line",
  "fullLine",
  "paragraph",
  "document",
  "nonWhitespaceSequence",
  "url",
] as const;
export const WORKING_MODIFIERS = [
  "ordinalScope",
  "relativeScope",
  "interiorOnly",
  "leading",
  "trailing",
  "extendThroughStartOf",
  "extendThroughEndOf",
  "everyScope",
  "excludeInterior",
  "keepEmptyFilter",
  "startOf",
  "endOf",
  "keepContentFilter",
] as const;
export const WORKING_PAIRS = [
  "doubleQuotes",
  "singleQuotes",
  "backtickQuotes",
  "parentheses",
  "curlyBrackets",
  "squareBrackets",
  "angleBrackets",
  "any",
] as const;
export const WORKING_MARKS = [
  "currentSelection",
  "previousTarget",
  "previousSource",
  "nothing",
] as const;
/** Compound targets that need a cursor on each of several targets, which the window's one selection cannot hold. */
export const REFUSED_COMPOUND_TARGETS = ["verticalRange"] as const;
