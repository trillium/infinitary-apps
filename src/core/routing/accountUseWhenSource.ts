import { accountKeyOn } from "../placed/placedAccounts";
import type { SettingsStore } from "../storage/settingsStore";
import type { UseWhenSource } from "./accountRouter";
import { anywayStore } from "./fork_useAnyway";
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
    "accountUseWhen" | "preferEnds" | "stretchBaselines" | "setStretchBaseline" | "prefixed"
  >,
  someone: () => { any(): boolean; lastHereAt(now: number): number | undefined } | undefined,
  now: () => number,
  tasks: Pick<ProjectTasks, "listActive">,
  /** The account key a task on a computer is bound to now, as that computer reports it. */
  accountOf: (deviceId: string, taskId: string) => string | undefined,
): UseWhenSource {
  const anyway = anywayStore(settings);
  return {
    rule: (key) => settings.accountUseWhen()[key],
    preferEnd: (key) => settings.preferEnds()[key],
    baseline: (key) => settings.stretchBaselines()[key],
    keepBaseline: (key, baseline) => settings.setStretchBaseline(key, baseline),
    // A task keeps its slot from its start until it finishes or waits on the captain, idle between turns included.
    agentsOn: (key, exceptTaskId) =>
      tasks.listActive().filter((task) => {
        if (task.id === exceptTaskId || task.delivery?.captainWait) return false;
        // A Switch or a move writes no account on a task's record there, so a computer's own report names it.
        const bound = task.deviceId
          ? accountOf(task.deviceId, task.id)
          : task.accountId
            ? accountKeyOn(null, task.accountId)
            : undefined;
        return bound === key;
      }).length,
    hereNow: () => someone()?.any() ?? false,
    lastHereAt: () => someone()?.lastHereAt(now()),
    passUntil: (key, work) => anyway.passUntil(key, work, now()),
    passes: (key) =>
      anyway
        .passes(now())
        .flatMap((pass) => (pass.account === key ? [{ for: pass.for, until: pass.until }] : [])),
    anywayOffer: () => anyway.offerOn(),
  };
}
