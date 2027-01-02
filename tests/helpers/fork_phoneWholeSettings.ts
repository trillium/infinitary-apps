import type { Core } from "@core/index";

/**
 * The draft automation a computer was given for the phone's All settings
 * journey to delete, by its core, so one that was deleted is not saved again.
 */
const given = new WeakMap<Core, Promise<string | null>>();

/**
 * One automation for the journey to delete, saved as Settings, Automation
 * saves one, on a computer that holds none: the Settings pages' part's
 * computer holds its own and is left as it is. A draft, so it never runs.
 */
function givenAutomation(core: Core): Promise<string | null> {
  let rule = given.get(core);
  if (!rule) {
    rule = core.dispatch("inf:automation:list", []).then(async (list) => {
      if (list.state !== "ready" || list.rules.length > 0) return null;
      const saved = await core.dispatch("inf:automation:save", [
        {
          name: "Friday wrap-up",
          spec: { kind: "weekly", days: [5], hour: 16, minute: 0, timeZone: "America/Los_Angeles" },
          prompt: "Write a short summary of this week's finished tasks.",
        },
      ]);
      return saved.id;
    });
    given.set(core, rule);
  }
  return rule;
}

/**
 * Fork: what the computer holds of the settings the phone's All settings
 * journey changes (docs/helper/fork_whole-settings.md), read from each
 * setting's own owner. The first read also gives the computer the automation
 * the journey deletes: the test computer's own requests are upstream's, and
 * this reading is the one the fork adds to.
 */
export async function phoneWholeSettingsState(core: Core) {
  const automation = await givenAutomation(core);
  const appearance = await core.dispatch("inf:settings:appearance:get", []);
  const automations = await core.dispatch("inf:automation:list", []);
  return {
    automation,
    automations: automations.state === "ready" ? automations.rules.map((rule) => rule.id) : [],
    earlyReset: await core.dispatch("inf:settings:early-reset:get", []),
    language: appearance.language ?? "none",
    size: appearance.size ?? null,
    washStrength: appearance.washStrength ?? null,
  };
}
