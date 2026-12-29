import { HERE } from "@shared/deviceNames";
import { AUTOMATIC_COMPUTER } from "@shared/placement";
import { RUNS_ON_THIS_MAC } from "@shared/repos";
import type { AccountAskAnswer } from "../computers/fork_launchOn";
import { NOTHING_SPAWNED } from "../pi/crewTools";
import { expectTaskProject, forgetTaskProject, type ProjectTasks } from "../routing/taskProjects";
import type { CrewSupervisorOptions } from "./crewSupervisorOptions";

/**
 * "Launch this task on that account on that computer" (fork; docs/helper/fork_task-own-account.md), as `update_task`'s `account` asks it: the task,
 * the computer and the account are each named, and each is checked before
 * anything is written.
 *
 * - The computer is the one the same call's `runs_on` names, else the
 *   task's own Runs on; Automatic or none is refused, since an account is
 *   one computer's own.
 * - Where it runs is judged by the rule `runs_on` already has
 *   (`TaskPlacement.runsOnRefusal`): open work that has not started, on a
 *   computer on the list that takes new work.
 * - A computer out of reach is refused here, where a plain `runs_on` would
 *   wait for it: the launch names its target, so it is never left to start
 *   somewhere unseen.
 * - The account is checked by the facts every pick reads
 *   (`AccountAttachment.resolveAsk`, `fork_launchOn.ts`).
 *
 * A refusal changes nothing and chooses no other account or computer.
 */
export function taskAccountAsk(
  options: Pick<CrewSupervisorOptions, "tasks" | "accounts" | "machines">,
  runsOnRefusal: (taskId: string, ask: string | null) => string | undefined,
  input: { taskId: string; name: string; runsOn: string | null | undefined; model?: string },
): AccountAskAnswer {
  const record = options.tasks.get(input.taskId);
  // i18n-exempt: a tool answer served only to the first mate, in English
  if (!record) return { ok: false, refused: `No task ${input.taskId}.` };
  const handle = `${record.key || record.id} "${record.title}"`;
  // i18n-exempt: a tool answer served only to the first mate, in English
  const refused = (why: string): AccountAskAnswer => ({
    ok: false,
    refused: `${handle} was not put on that account: ${why}`,
  });
  const where = input.runsOn !== undefined ? input.runsOn : (record.shape?.runs_on_ask ?? null);
  // i18n-exempt: a tool answer served only to the first mate, in English
  if (!where || where === AUTOMATIC_COMPUTER)
    return refused(
      `an account is one computer's own, so the task needs its computer named too. Nothing changed. Pass runs_on with the computer's name or id, or ${RUNS_ON_THIS_MAC}, in the same call.`,
    );
  const runsOnRefused = runsOnRefusal(input.taskId, where);
  if (runsOnRefused) return { ok: false, refused: runsOnRefused };
  const model = input.model ?? record.shape?.override_model_id;
  return accountThere(options, {
    taskId: input.taskId,
    handle,
    name: input.name,
    where,
    ...(model?.trim() ? { model: model.trim() } : {}),
  });
}

/**
 * The half every launch shares, once its computer is named and passed the
 * Runs on rule: the computer is in reach, and the account is checked by the
 * facts every pick reads.
 */
function accountThere(
  options: Pick<CrewSupervisorOptions, "accounts" | "machines">,
  input: { taskId: string; handle: string; name: string; where: string; model?: string },
): AccountAskAnswer {
  const { handle, where } = input;
  // i18n-exempt: a tool answer served only to the first mate or a connected program, in English
  const refused = (why: string): AccountAskAnswer => ({
    ok: false,
    refused: `${handle} was not put on that account: ${why}`,
  });
  const deviceId = where === RUNS_ON_THIS_MAC ? null : where;
  const computer = deviceId ? (options.machines?.nameOf(deviceId) ?? deviceId) : HERE.this;
  // i18n-exempt: a tool answer served only to the first mate or a connected program, in English
  if (deviceId && options.machines && !options.machines.ready(deviceId, input.taskId))
    return refused(
      `${computer} is out of reach now. Nothing changed, and no other computer or account was chosen for it. It passes once ${computer} is connected again.`,
    );
  const resolve = options.accounts?.resolveAsk;
  // i18n-exempt: a tool answer served only to the first mate or a connected program, in English
  if (!resolve) return refused("this computer keeps no accounts to name. Nothing changed.");
  return resolve({
    name: input.name,
    handle,
    taskId: input.taskId,
    deviceId,
    computer,
    ...(input.model ? { model: input.model } : {}),
  });
}

/**
 * The same launch asked of a task not filed yet (a connected program's
 * `new_task` with `account`, docs/connector.md, "Starting a task"): the
 * check runs before a row exists, on the computer `commission` already
 * resolved and passed through the Runs on rule, so a refusal files and
 * starts nothing. `taskId` is the id the row will take; its project is told
 * to routing first (`expectTaskProject`), so Use on reads it.
 */
export function newTaskAccountAsk(
  options: Pick<CrewSupervisorOptions, "accounts" | "machines">,
  input: {
    taskId: string;
    title: string;
    name: string;
    runsOn: string | undefined;
    model?: string;
  },
): AccountAskAnswer {
  const handle = `"${input.title}"`;
  // i18n-exempt: a tool answer served only to a connected program, in English
  if (!input.runsOn || input.runsOn === AUTOMATIC_COMPUTER)
    return {
      ok: false,
      refused: `${handle} was not put on that account: an account is one computer's own, so the task needs its computer named too. Nothing changed. Name the computer by its name or id, or ${RUNS_ON_THIS_MAC}, in the same call.`,
    };
  return accountThere(options, {
    taskId: input.taskId,
    handle,
    name: input.name,
    where: input.runsOn,
    ...(input.model?.trim() ? { model: input.model.trim() } : {}),
  });
}

/** Why an edit of where a task runs is refused while it is asked onto an account, or undefined. */
export function runsOnLeavesAccountAsk(
  record: {
    key?: string | null;
    id: string;
    title: string;
    shape?: { account_ask?: string } | null;
  },
  runsOn: string | null,
): string | undefined {
  const ask = record.shape?.account_ask;
  if (!ask) return undefined;
  // i18n-exempt: a tool answer served only to the first mate, in English
  return `${record.key || record.id} "${record.title}" is asked to run on one account (${ask}), which is its computer's own, so where it runs cannot change alone${runsOn === null ? "" : ` to ${runsOn}`}. Nothing changed. Pass account with runs_on to name the account there, or account any to let any account serve it.`;
}

/** Why a started task asked onto an account does not move to another computer, or undefined. */
export function computerMoveLeavesAccountAsk(
  record: { shape?: { account_ask?: string } | null },
  handle: string,
): string | undefined {
  const ask = record.shape?.account_ask;
  if (!ask) return undefined;
  // i18n-exempt: a tool answer served only to the first mate, in English
  return `${handle} did not move: it is asked to run on one account (${ask}), which is its computer's own, so it stays on that computer and took no other. It moves once update_task account any clears the ask.`;
}

/**
 * `TaskIntake.commission`'s own use of `newTaskAccountAsk`: the account's
 * key the new row is filed with (`WorkShape.account_ask`), or the refusal
 * thrown before a row exists, as its Runs on refusal is.
 */
export function commissionAccountAsk(
  tasks: ProjectTasks & { projects: { forRepo(repoId: string): { id: string } | undefined } },
  check: (input: Parameters<typeof newTaskAccountAsk>[1]) => AccountAskAnswer,
  input: {
    taskId: string;
    title: string;
    repoId: string | null;
    name: string;
    runsOn: string | undefined;
    model?: string;
  },
): string {
  const { repoId, ...ask } = input;
  expectTaskProject(
    tasks,
    input.taskId,
    repoId ? (tasks.projects.forRepo(repoId)?.id ?? null) : null,
  );
  let asked: AccountAskAnswer;
  try {
    asked = check(ask);
  } finally {
    forgetTaskProject(tasks, input.taskId);
  }
  if (!asked.ok) throw new Error(`${NOTHING_SPAWNED} ${asked.refused}`);
  return asked.key;
}
