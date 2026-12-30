import type { AccountView } from "@shared/accounts";
import { afterEach, describe, expect, it } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  type SetupExtras,
  setup,
} from "../../../tests/helpers/crewHarness";
import { freshDatabase } from "../../../tests/helpers/database";
import { firstmateUpdateTask } from "../../../tests/helpers/firstmateUpdateTask";
import {
  LAUNCH_MODEL,
  LAUNCH_NOW,
  LAUNCH_PROVIDER,
  type LaunchFleetFacts,
  launchAccount,
  launchFleet,
} from "../../../tests/helpers/fork_launchFleet";
import { laneModelOf, laneReading } from "../computers/fork_laneAsk";
import type { AccountAskAnswer } from "../computers/fork_launchOn";
import type { CrewMachines } from "../placed/crewMachines";
import { ONLY_ASKED_MODEL } from "../placed/placedSpecs";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { newTaskAccountAsk } from "./fork_taskAccountAsk";

/**
 * What holds a task to the model it was launched on once the launch is made
 * (fable-cw5.53.2; docs/helper/fork_usage-lanes.md): the first mate's own
 * call, a restart, a client that answers on another model, a computer too
 * old to hold it, and the model's own Use when rule.
 */

fakeCrewTimersEachTest();

const FABLE = `${LAUNCH_PROVIDER}/${LAUNCH_MODEL}`;
const OPUS = { provider: LAUNCH_PROVIDER, id: "claude-opus-5-5" };
const disposals: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const dispose of disposals.splice(0)) await dispose();
});

function crew(
  options: { facts?: LaunchFleetFacts; extras?: SetupExtras; opensOn?: typeof OPUS } = {},
) {
  let tasks: { get(taskId: string): unknown } = { get: () => undefined };
  const { accounts } = launchFleet(
    [launchAccount("one"), launchAccount("two", { pinned: true })],
    () => tasks,
    { models: [LAUNCH_MODEL, OPUS.id], ...options.facts },
  );
  const crewmate = fakeCrewmate({
    model: options.opensOn ?? { provider: LAUNCH_PROVIDER, id: LAUNCH_MODEL },
  });
  const h = setup(crewmate, {
    accounts,
    routedModel: { provider: LAUNCH_PROVIDER, id: LAUNCH_MODEL },
    alsoServes: ["claude"],
    movePick: () => OPUS,
    ...options.extras,
  });
  tasks = h.tasks;
  disposals.push(() => h.supervisor.disposeAll());
  const task = h.supervisor.intake.plan({
    title: "Count the open cards",
    intent: { goal: "The number of open cards is known.", userWords: "" },
  });
  const update = firstmateUpdateTask(h);
  const settle = async () => {
    await h.supervisor.starts.startQueuedNow(task.id, { audience: "captain", direct: true });
    await h.supervisor.starts.startingBehind(task.id);
    return h.tasks.get(task.id);
  };
  return { h, crewmate, task, update, settle };
}

const LANE = { account: "one", runs_on: "this-mac", override_model_id: "Fable week" };

describe("the first mate's own call", () => {
  it("pins the account and the model in one update_task, and the task starts there", async () => {
    const { h, task, update, settle } = crew();
    const answer = await update({ task: task.key, ...LANE });
    expect(answer).toContain(`Only model: only ${LAUNCH_MODEL} (${FABLE})`);
    expect(h.tasks.get(task.id)?.shape).toMatchObject({
      account_ask: "one",
      model_ask: FABLE,
      override_model_id: FABLE,
    });
    expect(await settle()).toMatchObject({ status: "active", accountId: "one", model: FABLE });
  });

  it("pins nothing when the model is not on that account", async () => {
    const { h, task, update } = crew();
    const answer = await update({
      task: task.key,
      ...LANE,
      override_model_id: "claude-sonnet-5-6",
    });
    expect(answer).toContain("does not serve claude-sonnet-5-6");
    expect(h.tasks.get(task.id)).toMatchObject({ status: "open" });
    expect(h.tasks.get(task.id)?.shape?.account_ask).toBeUndefined();
  });

  it("does not move started pinned work by naming another model", async () => {
    const { h, task, update, settle } = crew();
    await update({ task: task.key, ...LANE });
    await settle();
    const answer = await update({ task: task.key, override_model_id: OPUS.id });
    expect(answer).toContain("asked to run on one model");
    expect(h.tasks.get(task.id)?.model).toBe(FABLE);
  });
});

describe("a client on another model", () => {
  it("has its turn stopped, and the record says what answered and that it stopped", async () => {
    const { h, crewmate, task, update, settle } = crew();
    await update({ task: task.key, ...LANE });
    await settle();
    crewmate.emit({
      type: "model_served",
      model: OPUS,
      fallback: { from: { provider: LAUNCH_PROVIDER, id: LAUNCH_MODEL } },
    });
    expect(crewmate.aborts).toHaveLength(1);
    expect(h.tasks.get(task.id)?.model).toBe(`${OPUS.provider}/${OPUS.id}`);
    const said = h.tasks.timeline(task.id).map((event) => event.text ?? "");
    expect(said.join("\n")).toContain(`asked to run on ${FABLE} alone, so its turn was stopped`);
  });

  it("is given no brief when it opens on another model than the pinned one", async () => {
    const { h, crewmate, task, update, settle } = crew({ opensOn: OPUS });
    await update({ task: task.key, ...LANE });
    await settle();
    expect(crewmate.promptCalls).toEqual([]);
    expect(h.tasks.get(task.id)?.status).toBe("open");
  });
});

describe("the task's record", () => {
  it("keeps the pinned model across a restart", () => {
    const db = freshDatabase();
    const repos = {
      get: () => ({
        delivery: "direct-pr" as const,
        autonomy: false,
        rigor: "standard" as const,
        kind: "project" as const,
      }),
    };
    const tasks = new TaskService({ db, repos });
    tasks.projects.ensureForRepo({ id: "project", name: "Harbour" });
    const task = seedTask(tasks, {
      id: "pinned",
      title: "Build it",
      repoId: "project",
      status: "queued",
      shape: { kind: "unclear" },
    });
    tasks.updateFields(
      task.id,
      {
        accountAsk: { ask: "one", words: "only one" },
        laneModel: { model: FABLE, words: "only Fable" },
      },
      "firstmate",
    );
    // Read by a new service over the same record, as after a restart.
    const again = new TaskService({ db, repos });
    expect(again.get(task.id)?.shape).toMatchObject({
      account_ask: "one",
      model_ask: FABLE,
      override_model_id: FABLE,
    });
  });
});

describe("a lane another rule or computer holds back", () => {
  const lane = { model: FABLE, modelName: "Fable 5.2", buckets: [], unknown: [] };
  const ask = (over: { ruleHolds?: boolean; changes?: string[] }) =>
    newTaskAccountAsk(
      {
        accounts: {
          resolveAsk: (): AccountAskAnswer => ({ ok: true, key: "one@old", label: "One", lane }),
        },
        machines: {
          nameOf: () => "mewtwo",
          ready: () => true,
          listsChange: (_id: string, change: string) => (over.changes ?? []).includes(change),
        } as unknown as CrewMachines,
        router: { modelRuleHolds: () => over.ruleHolds === true },
      } as unknown as Parameters<typeof newTaskAccountAsk>[0],
      { taskId: "t1", title: "Build it", name: "one", runsOn: "old", lane: LAUNCH_MODEL },
    );

  it("refuses a computer whose version cannot hold a conversation to one model", () => {
    expect(ask({})).toMatchObject({
      ok: false,
      refused: expect.stringContaining("mewtwo runs an older version"),
    });
    expect(ask({ changes: [ONLY_ASKED_MODEL] })).toMatchObject({ ok: true });
  });

  it("refuses a model its own Use when rule holds", () => {
    expect(ask({ changes: [ONLY_ASKED_MODEL], ruleHolds: true })).toMatchObject({
      ok: false,
      refused: expect.stringContaining("Fable 5.2 is held by its own Use when rule"),
    });
  });
});

describe("which buckets a lane draws on", () => {
  const account: AccountView = launchAccount("one");
  const window = (id: string, label: string, percentRemaining: number) => ({
    id,
    label,
    percentRemaining,
    resetsAtMs: LAUNCH_NOW + 3_600_000,
    windowSeconds: 7 * 86_400,
  });
  const read = (id: string, windows: ReturnType<typeof window>[]) =>
    laneReading(
      account,
      { provider: LAUNCH_PROVIDER, id },
      [
        {
          provider: "claude",
          label: "Claude",
          accountId: "one",
          status: "ok",
          stale: false,
          windows,
        },
      ],
      LAUNCH_NOW,
    );

  it("says what the reading leaves out, and never fills it in", () => {
    // A reading with no model's own week cannot say whether Fable has one.
    const plain = read(LAUNCH_MODEL, [window("seven_day", "weekly", 76)]);
    expect(plain.buckets.map((bucket) => bucket.name)).toEqual(["weekly"]);
    expect(plain.unknown.join(" ")).toContain("lists no model's own week");
    expect(plain.unknown.join(" ")).toContain("leaves out the 5-hour session");
    // A refusal's weekly that names no model is not called Fable's.
    const refused = read(LAUNCH_MODEL, [
      window("seven_day", "weekly", 76),
      window("seven_day_overage_included", "weekly for newer models", 0),
    ]);
    expect(refused.buckets.map((bucket) => bucket.name)).toEqual(["weekly"]);
    expect(refused.unknown.join(" ")).toContain("does not say which model's");
  });

  it("counts a week of Fable's own against Fable alone", () => {
    const windows = [window("seven_day", "weekly", 47), window("model:fable", "Fable weekly", 94)];
    expect(read(LAUNCH_MODEL, windows).buckets.map((bucket) => bucket.name)).toEqual([
      "weekly",
      "Fable weekly",
    ]);
    expect(read(OPUS.id, windows).buckets.map((bucket) => bucket.name)).toEqual(["weekly"]);
  });

  it("asks for the id when plain words fit more than one family", () => {
    const listed = [LAUNCH_MODEL, OPUS.id].map((id) => ({ provider: LAUNCH_PROVIDER, id }));
    expect(laneModelOf("opus", listed)).toMatchObject({ ok: true, model: { id: OPUS.id } });
    expect(laneModelOf("claude", listed)).toMatchObject({ ok: false });
    expect(laneModelOf("the week", listed)).toMatchObject({ ok: false, matches: [] });
  });
});
