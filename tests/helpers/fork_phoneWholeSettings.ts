import type { Core } from "@core/index";

/**
 * Fork: what the computer holds of the settings the phone's All settings
 * journey changes (docs/helper/fork_whole-settings.md), read from each
 * setting's own owner.
 */
export async function phoneWholeSettingsState(core: Core) {
  const appearance = await core.dispatch("inf:settings:appearance:get", []);
  return {
    earlyReset: await core.dispatch("inf:settings:early-reset:get", []),
    size: appearance.size ?? null,
    washStrength: appearance.washStrength ?? null,
  };
}
