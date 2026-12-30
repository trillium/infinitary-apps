import { randomUUID } from "node:crypto";
import type { AccountView } from "@shared/accounts";
import { offeringKey } from "@shared/modelSlots";
import { RUNS_ON_THIS_MAC } from "@shared/repos";
import type { ComputerServedModel } from "@shared/signIns";
import type { AccountFacts } from "../computers/accountFacts";
import {
  type LaneBucket,
  laneModelOf,
  laneReading,
  laneWait,
  modelAskOf,
} from "../computers/fork_laneAsk";
import { accountKeyOn, accountOnKey } from "../placed/accountKeys";
import { expectTaskProject, forgetTaskProject, type ProjectTasks } from "../routing/taskProjects";
import type { TaskRecord } from "../storage/taskRecords";
import type { TaskPlacement } from "./taskPlacement";

/**
 * The lanes a launch can name (fork; docs/helper/fork_usage-lanes.md): every
 * account of every computer, the models it lists, which allowance each draws
 * on, how much of it is used, and whether a launch there would start now. The
 * verdict is the launch's own check asked of no task
 * (`TaskPlacement.newAccountAsk`), so the list never says yes to a lane a
 * launch then refuses. It reads only what each account last reported.
 */

export type LanesAsk = {
  /** One account, by its login email, its name in Settings or its id. */
  account?: string;
  /** One computer, by its name or id, or `this-mac`. */
  computer?: string;
  /** One model, by its id or plain words; absent, the models placed at a level. */
  model?: string;
  /** The project the work is in, which an account's Use on reads. */
  projectId?: string | null;
};

export type LaneModelRow = {
  model: string;
  /** `waits`: a launch is taken there and starts once the spent allowance resets. */
  can_start: "yes" | "waits" | "no";
  why?: string;
  /** The buckets this model draws on beside the account's own. */
  own_buckets: LaneBucket[];
};

export type LaneAccountRow = {
  computer: string;
  computer_name: string;
  account: string;
  account_id: string;
  /** The buckets every model of the account draws on. */
  buckets: LaneBucket[];
  /** What the account's reading leaves open, in words. */
  unknown: string[];
  models: LaneModelRow[];
};

export type LanesAnswer = {
  at: string;
  accounts: LaneAccountRow[];
  /** Computers that have not said which accounts they have. */
  out_of_reach: string[];
};

export type LanesDeps = {
  tasks: Omit<ProjectTasks, "get"> & { get(taskId: string): TaskRecord | undefined };
  placement: Pick<TaskPlacement, "newAccountAsk" | "resolveRunsOn" | "workComputers">;
  facts(deviceId: string | null): AccountFacts | null;
  homeName(): string;
  /** Whether a model sits at a level, so routing may pick it. */
  atLevel(model: { provider: string; id: string }): boolean;
  now(): number;
};

const same = (a: string | undefined, b: string) => a?.trim().toLowerCase() === b.toLowerCase();

function loginOf(account: AccountView): string | undefined {
  return account.identity ?? account.tokenLogin?.login;
}

function accountNamed(account: AccountView, asked: string): boolean {
  return (
    account.id === asked || [loginOf(account), account.label].some((name) => same(name, asked))
  );
}

/** Every lane the ask leaves in, in the order the computers list their accounts. */
export function lanesNow(deps: LanesDeps, ask: LanesAsk): LanesAnswer {
  const now = deps.now();
  const out: LanesAnswer = {
    at: new Date(now).toISOString(),
    accounts: [],
    out_of_reach: [],
  };
  const places = [
    { id: null, runsOn: RUNS_ON_THIS_MAC as string, name: deps.homeName() },
    ...deps.placement.workComputers().map(({ id, name }) => ({ id, runsOn: id, name })),
  ].filter(
    (place) =>
      !ask.computer ||
      same(place.runsOn, ask.computer.trim()) ||
      same(place.name, ask.computer.trim()),
  );
  for (const place of places) {
    const facts = deps.facts(place.id);
    if (!facts) {
      out.out_of_reach.push(place.name);
      continue;
    }
    for (const account of facts.accounts) {
      if (ask.account && !accountNamed(account, ask.account.trim())) continue;
      out.accounts.push(accountLanes(deps, ask, place, facts, account, now));
    }
  }
  return out;
}

function accountLanes(
  deps: LanesDeps,
  ask: LanesAsk,
  place: { id: string | null; runsOn: string; name: string },
  facts: AccountFacts,
  account: AccountView,
  now: number,
): LaneAccountRow {
  const listed = facts.served?.find((entry) => entry.accountId === account.id)?.models ?? [];
  const row: LaneAccountRow = {
    computer: place.runsOn,
    computer_name: place.name,
    account: loginOf(account) ?? account.label,
    account_id: account.id,
    buckets: [],
    unknown: [],
    models: [],
  };
  // i18n-exempt: read by a connected program, never shown to a person
  const unknown = new Set<string>(
    listed.length === 0 ? ["this account has not said which models it serves"] : [],
  );
  for (const model of modelsIn(deps, ask, listed)) {
    const reading = laneReading(account, model, facts.quota?.providers, now);
    if (row.buckets.length === 0)
      row.buckets = reading.buckets.filter((bucket) => bucket.of === "every model");
    for (const words of reading.unknown) unknown.add(words);
    const refused = whyNot(deps, ask, place.runsOn, account.id, offeringKey(model));
    const waits = laneWait(reading);
    // i18n-exempt: read by a connected program, never shown to a person
    const spent = waits && `${waits.names} is spent${waits.until ? ` until ${waits.until}` : ""}`;
    const why = refused ?? spent;
    row.models.push({
      model: offeringKey(model),
      can_start: refused ? "no" : waits ? "waits" : "yes",
      ...(why ? { why } : {}),
      own_buckets: reading.buckets.filter((bucket) => bucket.of === "this model"),
    });
  }
  row.unknown = [...unknown];
  return row;
}

/** The account's models the ask leaves in: the one it names, or those placed at a level. */
function modelsIn(
  deps: LanesDeps,
  ask: LanesAsk,
  listed: readonly ComputerServedModel[],
): readonly ComputerServedModel[] {
  if (ask.model === undefined) return listed.filter((model) => deps.atLevel(model));
  const found = laneModelOf(ask.model, listed);
  return found.ok ? [found.model] : found.matches;
}

/** Why a launch on this lane would be refused now, by the launch's own check, or undefined. */
function whyNot(
  deps: LanesDeps,
  ask: LanesAsk,
  runsOn: string,
  accountId: string,
  lane: string,
): string | undefined {
  // A task that is never filed: the check reads its project and nothing else of it.
  const taskId = randomUUID();
  try {
    deps.placement.resolveRunsOn(runsOn);
    expectTaskProject(deps.tasks, taskId, ask.projectId ?? null);
    const answer = deps.placement.newAccountAsk({
      taskId,
      // i18n-exempt: only a refusal carries it, to a connected program
      title: "A new task",
      name: accountId,
      runsOn,
      lane,
    });
    return answer.ok ? undefined : (answer.why ?? answer.refused);
  } catch (caught) {
    return caught instanceof Error ? caught.message : String(caught);
  } finally {
    forgetTaskProject(deps.tasks, taskId);
  }
}

/** What a pinned task was asked onto and what it really ran on, off its own record. */
export type TaskLane = {
  asked: { computer: string; account_id: string; model: string };
  /** Absent until it has started. */
  ran_on?: { computer: string; account_id?: string; model?: string };
  /** Whether what it ran on is what was asked; absent until it has started. */
  kept?: boolean;
};

/** The lane of a task pinned to one, or undefined for a task any model may serve. */
export function taskLane(deps: Pick<LanesDeps, "tasks">, taskId: string): TaskLane | undefined {
  const record = deps.tasks.get(taskId);
  const model = modelAskOf(record);
  const account = record?.shape?.account_ask;
  if (!record || !model || !account) return undefined;
  const on = accountOnKey(account);
  const asked = {
    computer: on.deviceId ?? RUNS_ON_THIS_MAC,
    account_id: on.accountId,
    model,
  };
  // A start binds the account and the model, so a record with neither has not run.
  if (!record.accountId && !record.model) return { asked };
  const deviceId = record.deviceId ?? null;
  return {
    asked,
    ran_on: {
      computer: deviceId ?? RUNS_ON_THIS_MAC,
      ...(record.accountId ? { account_id: record.accountId } : {}),
      ...(record.model ? { model: record.model } : {}),
    },
    kept:
      record.model === model &&
      record.accountId != null &&
      accountKeyOn(deviceId, record.accountId) === account,
  };
}

/** What the connector reads of the lanes, over the home's own crew (`startHomeConnector`). */
export function homeLanes(
  deps: Omit<LanesDeps, "tasks"> & {
    tasks: LanesDeps["tasks"] & {
      projects: { forRepo(repoId: string): { id: string } | undefined };
    };
  },
) {
  return {
    lanes: (ask: LanesAsk) => lanesNow(deps, ask),
    laneOf: (taskId: string) => taskLane(deps, taskId),
    projectOfRepo: (repoId: string) => deps.tasks.projects.forRepo(repoId)?.id ?? null,
  };
}
