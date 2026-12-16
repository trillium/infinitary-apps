import { HERE } from "./deviceNames.ts";
import * as m from "./i18n/messages.generated.ts";

/**
 * OpenCode's no-training free models, run through the person's installed
 * OpenCode (docs/opencode-client.md). The provider id accounts are stored
 * under. There is no sign-in and no secret.
 */

/** The provider id of OpenCode's free models on the installed program. */
export const OPENCODE_FREE_PROVIDER_ID = "opencode-free-models";

/**
 * OpenCode's install entry. The app ships and downloads no binary, and never
 * runs OpenCode's install script.
 */
export const OPENCODE_INSTALL_URL = "https://opencode.ai/download";

/** OpenCode's privacy terms for the models the typed list cites. */
export const OPENCODE_MODELS_URL = "https://opencode.ai/docs/console/models/";

/** The note beside the disabled chip while no program is installed. */
export function opencodeChipInstallNote(): string {
  return m.accountsOpenCodeInstallFirst();
}

/** The one sentence a computer with no OpenCode program shows. */
export function opencodeMissingText(here: string = HERE.this): string {
  return m.accountsOpenCodeMissing({ here });
}

/** The link beside the disabled chip, to OpenCode's install entry. */
export function opencodeInstallLink(): { label: string; url: string } {
  return { label: m.accountsOpenCodeInstallLink(), url: OPENCODE_INSTALL_URL };
}
