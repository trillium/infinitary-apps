import { AUTOMATIC_COMPUTER } from "@shared/placement";
import { RUNS_ON_THIS_MAC } from "@shared/repos";
import type { AccountAskAnswer } from "../computers/fork_launchOn";
import type { TaskService } from "../tasks/taskService";
import type { CrewStarts } from "./starts";
import type { TaskPlacement } from "./taskPlacement";

/**
 * "Launch this task on that account on that computer", asked by a connected
 * program of a task already filed (fork; the connector's `start_task`,
 * docs/connector.md, "Starting a task"). It is the first mate's own
 * `update_task` with `account`, `runs_on` and `start_now`, by the same
 * pieces in the same order: the computer is resolved
 * (`TaskPlacement.resolveRunsOn`), where it runs and its account are judged
 * (`runsOnRefusal`, `accountAsk`), the two asks are written in one edit
 * (`TaskService.updateFields`), and only then does the task start
 * (`CrewStarts.startQueuedNow`). A refusal writes and starts nothing and
 * chooses no other account or computer.
 *
 * A task that has started keeps its computer and account, so it is refused
 * with what passes; asked again onto the account and computer it is already
 * on, it answers `already` and starts nothing a second time.
 */

export type LaunchTaskAsk = { taskId: string; account: string; computer: string };

export type LaunchTaskAnswer =
  | {
      ok: true;
      start: "yes" | "already";
      /** The account as its refusals name it: its name, login and id. */
      account: string;
      /** The computer's id, or `this-mac`. */
      computer: string;
      text: string;
    }
  | { ok: false; refused: string };

export type LaunchTaskCrew = {
  tasks: Pick<TaskService, "get" | "atomic" | "updateFields"> & {
    starts: Pick<TaskService["starts"], "startAttemptOf">;
  };
  placement: Pick<
    TaskPlacement,
    "resolveRunsOn" | "runsOnRefusal" | "runsOnWords" | "accountAsk" | "accountNamed"
  >;
  starts: Pick<CrewStarts, "startQueuedNow">;
};

class LaunchRefused extends Error {}

export async function launchTaskOn(
  crew: LaunchTaskCrew,
  ask: LaunchTaskAsk,
): Promise<LaunchTaskAnswer> {
  const { tasks, placement } = crew;
  const record = tasks.get(ask.taskId);
  // i18n-exempt: a tool answer served only to a connected program, in English
  if (!record) return { ok: false, refused: `No task ${ask.taskId}. Nothing was started.` };
  const handle = `${record.key || record.id} "${record.title}"`;
  let where: string;
  try {
    where = placement.resolveRunsOn(ask.computer);
  } catch (caught) {
    // i18n-exempt: a tool answer served only to a connected program, in English
    return {
      ok: false,
      refused: `${handle} was not started: ${caught instanceof Error ? caught.message : String(caught)} Nothing changed, and no other computer or account was chosen for it.`,
    };
  }
  // i18n-exempt: a tool answer served only to a connected program, in English
  if (where === AUTOMATIC_COMPUTER)
    return {
      ok: false,
      refused: `${handle} was not started: an account is one computer's own, so the task needs one computer named. Nothing changed. Name the computer by its name or id, or ${RUNS_ON_THIS_MAC}.`,
    };

  // A task already started, or starting now, takes no new computer or account.
  if (record.status !== "open" || tasks.starts.startAttemptOf(record.id)) {
    const pinned = record.shape?.account_ask;
    const same =
      pinned && record.shape?.runs_on_ask === where
        ? placement.accountNamed({ taskId: record.id, name: ask.account, runsOn: where })
        : undefined;
    // i18n-exempt: a tool answer served only to a connected program, in English
    if (same?.ok && same.key === pinned)
      return {
        ok: true,
        start: "already",
        account: same.label,
        computer: where,
        text: `${handle} already runs on that account of that computer. Nothing was started a second time.`,
      };
    // i18n-exempt: a tool answer served only to a connected program, in English
    const started = placement.runsOnRefusal(record.id, where) ?? `${handle} is starting already.`;
    // i18n-exempt: a tool answer served only to a connected program, in English
    return {
      ok: false,
      refused: `${started} It was not put on that account, nothing changed, and no other account or computer was chosen for it. This passes only for a task that has not started${pinned ? `; this one is asked onto ${pinned}` : ""}. To run the work on that account of that computer, file it anew with account and computer named.`,
    };
  }

  let asked: Extract<AccountAskAnswer, { ok: true }>;
  try {
    asked = tasks.atomic(
      () => {
        const refused = placement.runsOnRefusal(record.id, where);
        if (refused) throw new LaunchRefused(refused);
        const answer = placement.accountAsk({
          taskId: record.id,
          name: ask.account,
          runsOn: where,
        });
        if (!answer.ok) throw new LaunchRefused(answer.refused);
        tasks.updateFields(
          record.id,
          {
            runsOn: { ask: where, words: placement.runsOnWords(record.id, where) },
            accountAsk: {
              ask: answer.key,
              // i18n-exempt: the task's timeline line, in the English update_task writes it in
              words: `only ${answer.label}${answer.note ? `. ${answer.note}` : ""}`,
            },
          },
          "captain",
        );
        return answer;
      },
      () => {},
    );
  } catch (caught) {
    if (caught instanceof LaunchRefused) return { ok: false, refused: caught.message };
    throw caught;
  }

  // The captain's own Start, with no turn of the first mate in between.
  const text = await crew.starts.startQueuedNow(record.id, { audience: "captain", direct: true });
  const now = tasks.get(record.id);
  if (now?.status !== "active" && !tasks.starts.startAttemptOf(record.id))
    // i18n-exempt: a tool answer served only to a connected program, in English
    return {
      ok: false,
      refused: `${text} ${handle} did not start. Its computer and its account (${asked.label}) are set on it and it took no other; it starts there once that passes.`,
    };
  return {
    ok: true,
    start: "yes",
    account: asked.label,
    computer: where,
    text: asked.note ? `${text} ${asked.note}` : text,
  };
}
