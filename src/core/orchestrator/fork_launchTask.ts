import { AUTOMATIC_COMPUTER } from "@shared/placement";
import { RUNS_ON_THIS_MAC } from "@shared/repos";
import { type AdminForce, accountForceOf, adminForceLine } from "../computers/fork_accountAsk";
import { type Lane, laneWait, laneWords } from "../computers/fork_laneAsk";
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

/** The lane a launch was put on, as its answer names it (docs/helper/fork_usage-lanes.md). */
export type LaunchedLane = {
  account: string;
  computer: string;
  model: string;
  buckets: Lane["buckets"];
  /** What the account's reading leaves open, in words. */
  unknown?: string[];
  /** Set while its allowance is spent: what it waits for. */
  waits?: string;
};

export function launchedLane(
  asked: Extract<AccountAskAnswer, { ok: true }> | undefined,
  computer: string,
): LaunchedLane | undefined {
  if (!asked?.lane) return undefined;
  const { model, buckets, unknown } = asked.lane;
  return {
    account: asked.label,
    computer,
    model,
    buckets,
    ...(unknown.length > 0 ? { unknown } : {}),
    ...(asked.note ? { waits: asked.note } : {}),
  };
}

export type LaunchTaskAsk = {
  taskId: string;
  account: string;
  computer: string;
  /** The one model it is pinned to beside that account (docs/helper/fork_usage-lanes.md); absent, any routing picks. */
  model?: string;
  /** Set when the captain asked this launch to go past the account's gates (`admin_force`). */
  adminForce?: AdminForce;
};

export type LaunchTaskAnswer =
  | {
      ok: true;
      /** `waiting`: its pinned allowance is spent, so it starts there at the reset. */
      start: "yes" | "already" | "waiting";
      /** The account as its refusals name it: its name, login and id. */
      account: string;
      /** The computer's id, or `this-mac`. */
      computer: string;
      /** Set when this launch went past the account's gates. */
      forced?: true;
      /** The lane it is pinned to, when a model was named. */
      lane?: LaunchedLane;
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

  const laneOf = (answer: Extract<AccountAskAnswer, { ok: true }>) => {
    const lane = launchedLane(answer, where);
    return lane ? { lane } : {};
  };

  // A task already started, or starting now, takes no new computer or account.
  if (record.status !== "open" || tasks.starts.startAttemptOf(record.id)) {
    const pinned = record.shape?.account_ask;
    const forced = accountForceOf(record) !== undefined;
    // A force is taken only at a launch, so one asked of started work is not "already".
    const same =
      pinned && record.shape?.runs_on_ask === where && (forced || !ask.adminForce)
        ? placement.accountNamed({
            taskId: record.id,
            name: ask.account,
            runsOn: where,
            ...(forced ? { force: true } : {}),
            ...(ask.model !== undefined ? { lane: ask.model } : {}),
          })
        : undefined;
    const sameModel =
      ask.model === undefined || (same?.ok && same.lane?.model === record.shape?.model_ask);
    // i18n-exempt: a tool answer served only to a connected program, in English
    if (same?.ok && same.key === pinned && sameModel)
      return {
        ok: true,
        start: "already",
        account: same.label,
        computer: where,
        ...laneOf(same),
        text: `${handle} already runs on that account of that computer. Nothing was started a second time.`,
      };
    // i18n-exempt: a tool answer served only to a connected program, in English
    const started = placement.runsOnRefusal(record.id, where) ?? `${handle} is starting already.`;
    // i18n-exempt: a tool answer served only to a connected program, in English
    return {
      ok: false,
      refused: `${started} It was not put on that account, nothing changed, and no other account or computer was chosen for it. This passes only for a task that has not started${pinned ? `; this one is asked onto ${pinned}${record.shape?.model_ask ? ` and ${record.shape.model_ask}` : ""}` : ""}. To run the work on that account of that computer, file it anew with account and computer named.`,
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
          ...(ask.adminForce ? { force: true } : {}),
          ...(ask.model !== undefined ? { lane: ask.model } : {}),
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
              ...(answer.force && ask.adminForce
                ? { force: adminForceLine(ask.adminForce, answer.label) }
                : {}),
            },
            ...(answer.lane
              ? { laneModel: { model: answer.lane.model, words: laneWords(answer.lane) } }
              : {}),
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
  // Its allowance is spent: the pins stand, and it starts there by itself at the reset, on nothing else.
  // i18n-exempt: a tool answer served only to a connected program, in English
  if (now?.status !== "active" && asked.lane && laneWait(asked.lane))
    return {
      ok: true,
      start: "waiting",
      account: asked.label,
      computer: where,
      ...laneOf(asked),
      text: `${handle} is set to that account and model and has not started. ${asked.note ?? ""}`.trim(),
    };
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
    ...(asked.force ? { forced: true as const } : {}),
    ...laneOf(asked),
    text: asked.note ? `${text} ${asked.note}` : text,
  };
}
