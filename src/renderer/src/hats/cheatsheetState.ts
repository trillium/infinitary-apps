import { type CheatsheetSettings, DEFAULT_CHEATSHEET } from "@shared/cursorlessCheatsheet";
import { createSwitchState, type SwitchView } from "../projects/switchState";

/**
 * The Cheatsheet panel switch as the core last pushed it (docs/hats.md, "The
 * cheatsheet"). Like the hats row, a row not yet read counts as off, so the
 * panel is not registered before the window knows the saved choice.
 */
export type CheatsheetView = SwitchView<CheatsheetSettings>;

const state = createSwitchState<CheatsheetSettings>({
  unread: { ...DEFAULT_CHEATSHEET, enabled: false },
  push: (listener) => window.infinitary.settings.onCursorlessCheatsheet(listener),
  get: () => window.infinitary.settings.getCursorlessCheatsheet(),
  set: (setting) => window.infinitary.settings.setCursorlessCheatsheet(setting),
});

export const applyCheatsheet = state.apply;
export const cheatsheetView = state.view;
export const rereadCheatsheet = state.reread;
export const refuseCheatsheet = state.refuse;
export const onCheatsheetChange = state.onChange;
export const useCheatsheet = state.use;
export const saveCheatsheet = state.save;
export const resetCheatsheet = state.reset;
