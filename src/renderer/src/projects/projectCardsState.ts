import { DEFAULT_PROJECT_CARDS, type ProjectCardsSettings } from "@shared/projectCards";
import { createSwitchState, type SwitchView } from "./switchState";

/** The Project cards switch as the core last pushed it (docs/project-cards.md). */
export type ProjectCardsView = SwitchView<ProjectCardsSettings>;

const state = createSwitchState<ProjectCardsSettings>({
  unread: { ...DEFAULT_PROJECT_CARDS, enabled: false },
  push: (listener) => window.infinitary.settings.onProjectCards(listener),
  get: () => window.infinitary.settings.getProjectCards(),
  set: (setting) => window.infinitary.settings.setProjectCards(setting),
});

export const applyProjectCards = state.apply;
export const projectCardsView = state.view;
export const rereadProjectCards = state.reread;
export const refuseProjectCards = state.refuse;
export const onProjectCardsChange = state.onChange;
export const useProjectCards = state.use;
export const saveProjectCards = state.save;
