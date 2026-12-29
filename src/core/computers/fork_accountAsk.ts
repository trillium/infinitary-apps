import { accountKeyOn } from "../placed/accountKeys";

/**
 * A task's own account (fork; docs/helper/fork_task-own-account.md): the
 * captain may say which one account a task runs on, beside the computer it
 * runs on (`WorkShape.runs_on_ask`). The ask is kept on the task's record
 * (`WorkShape.account_ask`, the account's key at the home), never in
 * memory and never as a preference, so it outlives a restart and no
 * Prefer for crew work, run-out move or resume changes it.
 *
 * The one reading every pick shares is `askAllows`: `AccountSelector` reads
 * only the asked account for that task, wherever it weighs, offers or
 * resumes one. While that account cannot serve, the task waits; it never
 * takes another.
 */

/** The decision row's line for a pick made among the one asked account. */
// i18n-exempt: a routing record's reason, read by the first mate's model, never shown as is.
export const ASKED_ACCOUNT_REASON = "asked for this task: only its named account is read";

/** Why a start is refused when the task's asked account is not the one that would serve it. */
// i18n-exempt: a could-not-start reason served to the first mate, as the other start refusals are.
export const ASKED_ACCOUNT_NOT_SERVING =
  "This task is asked to run on one account, which cannot serve it now, so it did not start and took no other account. It starts once that account serves again, or once update_task account names another account or any.";

/** Whether a task asked onto `ask` (undefined: any account) may be served by the account `key` names. */
export function askAllows(ask: string | undefined, key: string): boolean {
  return ask === undefined || ask === key;
}

/** Reads a task's asked account off its record, for `AccountSelectorsOptions.accountAsk`. */
export function accountAskReader(tasks: {
  get(taskId: string): unknown;
}): (taskId: string) => string | undefined {
  return (taskId) => {
    const record = tasks.get(taskId) as { shape?: { account_ask?: string } | null } | undefined;
    return record?.shape?.account_ask || undefined;
  };
}

/**
 * Whether a start that would bind `accountId` keeps the task's ask: true for
 * a task asked onto no account, and for one whose asked account is that one
 * on the computer its record says it starts on.
 */
export function startsOnAsked(
  record: { deviceId?: string | null; shape?: { account_ask?: string } | null } | undefined,
  accountId: string | undefined,
): boolean {
  const ask = record?.shape?.account_ask;
  if (!ask) return true;
  return accountId !== undefined && ask === accountKeyOn(record?.deviceId ?? null, accountId);
}
