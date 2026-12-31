import * as m from "./i18n/messages.generated.ts";
import type { SettingsPlace } from "./settingsPlaces";

/**
 * The fork's own rows in the subscriptions section, which `SETTINGS_PLACES`
 * spreads in. The voice service's two sit under Live voice (`ForkVoiceServiceRow`).
 */
export const FORK_SETTINGS_PLACES: readonly SettingsPlace[] = [
  { section: "subscriptions", item: "claude-token-folder", title: m.settingsClaudeTokensTitle },
  { section: "subscriptions", item: "recommendation-tool", title: m.settingsRecToolTitle },
  { section: "subscriptions", item: "early-reset", title: m.settingsEarlyResetTitle },
  { section: "subscriptions", item: "saved-token-first", title: m.settingsSavedTokenFirstTitle },
  {
    section: "subscriptions",
    item: "voice-service",
    title: m.forkVoiceServiceTitle,
    drawnOn: "home-settings",
  },
  {
    section: "subscriptions",
    item: "voice-service-filter",
    title: m.forkVoiceServiceFilterTitle,
    drawnOn: "home-settings",
  },
];
