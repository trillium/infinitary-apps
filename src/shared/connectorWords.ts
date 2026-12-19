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

/** The catalog message that words each consent, by name, for a saved fact that lists them (`saidList`). */
export const KIND_MESSAGE = {
  merge: "settingsConnectorKindMerge",
  discard: "settingsConnectorKindDiscard",
  request_write: "settingsConnectorKindRequestWrite",
  allows: "settingsConnectorKindAllows",
  validation: "settingsConnectorKindValidation",
  required_action: "settingsConnectorKindRequiredAction",
  browser: "settingsConnectorKindBrowser",
  integration: "settingsConnectorKindIntegration",
  danger: "settingsConnectorKindDanger",
  standing: "settingsConnectorKindStanding",
  app: "settingsConnectorKindApp",
  secrets: "settingsConnectorKindSecrets",
  connector: "settingsConnectorKindConnector",
  spend: "settingsConnectorKindSpend",
  account: "settingsConnectorKindAccount",
  install: "settingsConnectorKindInstall",
  stop: "settingsConnectorKindStop",
} as const satisfies Record<ConsentKind, string>;

/** The catalog message that words each ability, by name, for a saved fact that lists them (`saidList`). */
export const ABILITY_MESSAGE = {
  read: "settingsConnectorAbilityRead",
  notes: "settingsConnectorAbilityNotes",
  talk: "settingsConnectorAbilityTalk",
  answer: "settingsConnectorAbilityAnswer",
  run: "settingsConnectorAbilityRun",
  screens: "settingsConnectorAbilityScreens",
  commands: "settingsConnectorAbilityCommands",
} as const satisfies Record<ConnectorAbility, string>;
