import type { CommandServerApi, FocusedElementType, Hats } from "../cursorless/lib-common/index";
import type { CursorlessEngine } from "../cursorless/lib-engine/api/CursorlessEngineApi";
import type { HatTokenMapImpl } from "../cursorless/lib-engine/core/HatTokenMapImpl";
import { createCursorlessEngine } from "../cursorless/lib-engine/cursorlessEngine";
import { windowIde } from "../hats/hatAllocator";
import { isMessageBox, isTextBox } from "../hats/windowEditor";
import { windowScopeHandlers } from "../hats/windowScopes";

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

/**
 * Cursorless's phrase-start signal, which Talon's client touches as a phrase
 * begins: when its version changes, the engine keeps the hats as they are then,
 * and a command of the phrase that asks for them (`usePrePhraseSnapshot`) names those.
 */
/**
 * A message box is an editor the window edits, so the engine keeps the command.
 * Any other text box, a card or panel frame, and the task browser's page are
 * not, so the engine hands a cursor command back as a fallback for Talon to type.
 * A frame outside a card or panel stays with the page: only those frames are named.
 */
export function focusedElementType(): FocusedElementType {
  const focused = document.activeElement;
  if (isMessageBox(isTextBox(focused) ? focused : null)) return "textEditor";
  if (isTextBox(focused)) return "other";
  if (focused instanceof HTMLIFrameElement && isCardOrPanelFrame(focused)) return "other";
  if (focused instanceof Element && focused.closest("[data-browser-page]") !== null) return "other";
  return "textEditor";
}

function isCardOrPanelFrame(frame: HTMLIFrameElement): boolean {
  return frame.closest("[data-card-body], [data-side-panel]") !== null;
}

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
  });
  return engine;
}

/** What the engine resolves a spoken hat against: the hats as the overlay drew them. */
export async function nameHats(
  tokenHats: Parameters<HatTokenMapImpl["setTokenHats"]>[0],
): Promise<void> {
  const { hatTokenMap } = await cursorlessEngine();
  await (hatTokenMap as HatTokenMapImpl).setTokenHats(tokenHats);
}
