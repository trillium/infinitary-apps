import type { ConnectorAbility, ConsentKind } from "./connector";
import * as m from "./i18n/messages.generated.ts";

/** The words for a service's abilities and consents, on its connect card and in Settings (docs/connector.md). */
export const ABILITY_WORDS: Record<ConnectorAbility, () => string> = {
  read: () => m.settingsConnectorAbilityRead(),
  notes: () => m.settingsConnectorAbilityNotes(),
  talk: () => m.settingsConnectorAbilityTalk(),
  answer: () => m.settingsConnectorAbilityAnswer(),
  run: () => m.settingsConnectorAbilityRun(),
  screens: () => m.settingsConnectorAbilityScreens(),
  commands: () => m.settingsConnectorAbilityCommands(),
};

export const KIND_WORDS: Record<ConsentKind, () => string> = {
  merge: () => m.settingsConnectorKindMerge(),
  discard: () => m.settingsConnectorKindDiscard(),
  request_write: () => m.settingsConnectorKindRequestWrite(),
  allows: () => m.settingsConnectorKindAllows(),
  validation: () => m.settingsConnectorKindValidation(),
  required_action: () => m.settingsConnectorKindRequiredAction(),
  browser: () => m.settingsConnectorKindBrowser(),
  integration: () => m.settingsConnectorKindIntegration(),
  danger: () => m.settingsConnectorKindDanger(),
  standing: () => m.settingsConnectorKindStanding(),
  app: () => m.settingsConnectorKindApp(),
  secrets: () => m.settingsConnectorKindSecrets(),
  connector: () => m.settingsConnectorKindConnector(),
  spend: () => m.settingsConnectorKindSpend(),
  account: () => m.settingsConnectorKindAccount(),
  install: () => m.settingsConnectorKindInstall(),
  stop: () => m.settingsConnectorKindStop(),
};
