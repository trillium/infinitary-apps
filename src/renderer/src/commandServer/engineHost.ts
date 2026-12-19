import type { Hats } from "../cursorless/lib-common/index";
import type { CursorlessEngine } from "../cursorless/lib-engine/api/CursorlessEngineApi";
import type { HatTokenMapImpl } from "../cursorless/lib-engine/core/HatTokenMapImpl";
import { createCursorlessEngine } from "../cursorless/lib-engine/cursorlessEngine";
import { windowIde } from "../hats/hatAllocator";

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

let engine: Promise<CursorlessEngine> | undefined;

/** The Cursorless engine over the window, started on the first spoken command. */
export function cursorlessEngine(): Promise<CursorlessEngine> {
  engine ??= createCursorlessEngine({ ide: windowIde, hats: overlayHats });
  return engine;
}

/** What the engine resolves a spoken hat against: the hats as the overlay drew them. */
export async function nameHats(
  tokenHats: Parameters<HatTokenMapImpl["setTokenHats"]>[0],
): Promise<void> {
  const { hatTokenMap } = await cursorlessEngine();
  await (hatTokenMap as HatTokenMapImpl).setTokenHats(tokenHats);
}
