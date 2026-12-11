import { accountKeyOn } from "../placed/placedAccounts";
import type { SettingsStore } from "../storage/settingsStore";
import type { UseWhenSource } from "./accountRouter";
import type { ProjectTasks } from "./taskProjects";

/**
 * Use when as the home keeps it (docs/use-when.md): the saved rules, the
 * Prefer ends and the stretch baselines are read from the settings on every
 * pick, by account key, so a change takes hold at the next pick with no
 * restart, and every computer's accounts read the same record.
 */
export function accountUseWhenSource(
  settings: Pick<
    SettingsStore,
    "accountUseWhen" | "preferEnds" | "stretchBaselines" | "setStretchBaseline"
  >,
  someone: () => { any(): boolean; lastHereAt(now: number): number | undefined } | undefined,
  now: () => number,
  tasks?: Pick<ProjectTasks, "listActive">,
): UseWhenSource {
  return {
    rule: (key) => settings.accountUseWhen()[key],
    preferEnd: (key) => settings.preferEnds()[key],
    baseline: (key) => settings.stretchBaselines()[key],
    keepBaseline: (key, baseline) => settings.setStretchBaseline(key, baseline),
    // A task keeps its slot from its start until it finishes or waits on the captain, idle between turns included.
    agentsOn: (key, exceptTaskId) =>
      (tasks?.listActive?.() ?? []).filter(
        (task) =>
          task.id !== exceptTaskId &&
          task.accountId !== null &&
          !task.delivery?.captainWait &&
          accountKeyOn(task.deviceId ?? null, task.accountId) === key,
      ).length,
    hereNow: () => someone()?.any() ?? false,
    lastHereAt: () => someone()?.lastHereAt(now()),
  };
}
