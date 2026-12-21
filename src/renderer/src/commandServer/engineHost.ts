import type { CommandServerApi, FocusedElementType, Hats } from "../cursorless/lib-common/index";
import type { CursorlessEngine } from "../cursorless/lib-engine/api/CursorlessEngineApi";
import type { HatTokenMapImpl } from "../cursorless/lib-engine/core/HatTokenMapImpl";
import { createCursorlessEngine } from "../cursorless/lib-engine/cursorlessEngine";
import { windowIde } from "../hats/hatAllocator";
import { focusIsOther } from "../hats/windowEditor";
import { windowScopeHandlers } from "../hats/windowScopes";
import { windowQueryProvider, windowTreeSitter } from "./windowTreeSitter";

const noDisposal = { dispose: () => {} };

/**
 * The engine's own hat allocator stays off: the overlay places the hats a
 * person sees (`hats/hatAllocator.ts`) and hands them to the engine before
 * each command, so a spoken hat names the hat that is drawn.
 */
const overlayHats: Hats = {
  setHatRanges: async () => {},
  enabledHatStyles: {},
  onDidChangeEnabledHatStyles: () => noDisposal,
  isEnabled: false,
  onDidChangeIsEnabled: () => noDisposal,
};

/** The version of Talon's phrase-start signal the running request carries, or null when it carries none. */
let prePhraseVersion: string | null = null;

export function setPrePhraseVersion(version: string | null): void {
  prePhraseVersion = version;
}

/** A message box and the page are editors. Anywhere else the engine does not edit is not. */
export function focusedElementType(): FocusedElementType {
  return focusIsOther(document.activeElement) ? "other" : "textEditor";
}

/**
 * Cursorless's phrase-start signal, which Talon's client touches as a phrase
 * begins: when its version changes, the engine keeps the hats as they are then,
 * and a command of the phrase that asks for them (`usePrePhraseSnapshot`) names those.
 */
const commandServerApi: CommandServerApi = {
  getFocusedElementType: async () => focusedElementType(),
  signals: { prePhrase: { getVersion: async () => prePhraseVersion } },
};

let engine: Promise<CursorlessEngine> | undefined;

/** The Cursorless engine over the window, started on the first spoken command. */
export function cursorlessEngine(): Promise<CursorlessEngine> {
  engine ??= createCursorlessEngine({
    ide: windowIde,
    hats: overlayHats,
    commandServerApi,
    scopeHandlers: windowScopeHandlers,
    treeSitter: windowTreeSitter,
    treeSitterQueryProvider: windowQueryProvider,
  });
  return engine;
}

/** The languages of the editors the last named hats sit in: a phrase's hats can sit in a card's code that the window's own scan does not see. */
let hatLanguages = new Set<string>();

/**
 * Reads the grammar and queries of every language a block of code in the
 * window is in, and of the hats a command names, which the engine's scopes ask
 * for as a command runs.
 */
export async function loadCodeLanguages(engine: CursorlessEngine): Promise<void> {
  const ids = new Set([
    ...windowIde.visibleTextEditors.map((editor) => editor.document.languageId),
    ...hatLanguages,
  ]);
  await Promise.all([...ids].map((id) => engine.loadLanguage(id)));
}

/** What the engine resolves a spoken hat against: the hats as the overlay drew them. */
export async function nameHats(
  tokenHats: Parameters<HatTokenMapImpl["setTokenHats"]>[0],
): Promise<void> {
  hatLanguages = new Set(tokenHats.map((hat) => hat.token.editor.document.languageId));
  const { hatTokenMap } = await cursorlessEngine();
  await (hatTokenMap as HatTokenMapImpl).setTokenHats(tokenHats);
}
