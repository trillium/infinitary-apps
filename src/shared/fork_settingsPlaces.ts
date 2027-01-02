import * as m from "./i18n/messages.generated.ts";
import type { SettingsPlace } from "./settingsPlaces";

/**
 * The fork's own rows, in the subscriptions section and in Integrations, which `SETTINGS_PLACES`
 * spreads in. The voice service's two sit under Live voice (`ForkVoiceServiceRow`),
 * and only a home new enough to answer draws them, so command search leaves them out.
 */
export const FORK_SETTINGS_PLACES: readonly SettingsPlace[] = [
  { section: "subscriptions", item: "claude-token-folder", title: m.settingsClaudeTokensTitle },
  { section: "subscriptions", item: "recommendation-tool", title: m.settingsRecToolTitle },
  { section: "subscriptions", item: "early-reset", title: m.settingsEarlyResetTitle },
  { section: "subscriptions", item: "saved-token-first", title: m.settingsSavedTokenFirstTitle },
  {
    section: "subscriptions",
    item: "model-account-rules",
    title: m.settingsAccountModelRulesTitle,
  },
  {
    section: "subscriptions",
    item: "voice-service",
    title: m.forkVoiceServiceTitle,
    drawnOn: "state",
  },
  {
    section: "subscriptions",
    item: "voice-service-filter",
    title: m.forkVoiceServiceFilterTitle,
    drawnOn: "state",
  },
  // Drawn in IntegrationsTab above the GitHub sign-ins, in the home's own window.
  {
    section: "integrations",
    item: "use-github-cli",
    title: m.settingsIntegrationsUseGitHubCli,
    drawnOn: "home-settings",
  },
];

/**
 * The fork's switches in Settings, General that `GeneralTab` draws through
 * `ForkGeneralRows`, in the order it draws them; `SETTINGS_PLACES` spreads
 * them where they sit in the tab.
 */
export const forkGeneralPlaces: readonly SettingsPlace[] = [
  { section: "general", item: "screen-steps", title: m.settingsAppearanceScreenSteps },
  { section: "general", item: "update-keeps-crew", title: m.settingsUpdateKeepsCrewTitle },
];
