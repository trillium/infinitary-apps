import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONNECTOR_ABILITIES } from "@shared/connector";
import { afterEach, describe, expect, it } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  type SetupExtras,
  setup,
} from "../../../tests/helpers/crewHarness";
import {
  LAUNCH_MODEL,
  LAUNCH_NOW,
  LAUNCH_PROVIDER,
  type LaunchFleetFacts,
  launchAccount,
  launchFleet,
  ULTRA_OUT_OF_REACH,
} from "../../../tests/helpers/fork_launchFleet";
import { lanesNow, taskLane } from "../orchestrator/fork_lanes";
import { launchTaskOn } from "../orchestrator/fork_launchTask";
import { Connector } from "./connector";

/**
 * The captain's ask (fable-cw5.53.2): "how do we explicitly use an exact
 * usage bucket from an exact subscription lane". Claude Duet names the
 * account, the computer and the model; which allowance a task draws on
 * follows from the account and the model together, so both are pinned and
 * neither is ever swapped. Over the real crew supervisor, task record and
 * account selectors, wired as the core wires them.
 */

fakeCrewTimersEachTest();

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const FABLE = `${LAUNCH_PROVIDER}/${LAUNCH_MODEL}`;
const OPUS = { provider: LAUNCH_PROVIDER, id: "claude-opus-5-5" };
const MODELS = ["claude-fable-5-1", LAUNCH_MODEL, OPUS.id, "claude-haiku-5-5"];
const HOUR = 3_600_000;
const week = (id: string, label: string, percentRemaining: number) => ({
  id,
  label,
  percentRemaining,
  resetsAtMs: LAUNCH_NOW + 100 * HOUR,
  windowSeconds: 7 * 86_400,
});
const SESSION = {
  id: "five_hour",
  label: "session",
  percentRemaining: 60,
  resetsAtMs: LAUNCH_NOW + HOUR,
  windowSeconds: 5 * 3600,
};
/** As the usage endpoint reads for an account whose Fable has a week of its own. */
const FULL = [SESSION, week("seven_day", "weekly", 47), week("model:fable", "Fable weekly", 94)];

function connect(
  options: {
    one?: Parameters<typeof launchAccount>[1];
    facts?: LaunchFleetFacts;
    extras?: SetupExtras;
  } = {},
) {
  let tasks: { get(taskId: string): unknown } = { get: () => undefined };
  const { accounts, picked, selectors } = launchFleet(
    [launchAccount("one", options.one), launchAccount("two", { pinned: true })],
    () => tasks,
    { models: MODELS, windows: { one: FULL, two: FULL }, ...options.facts },
  );
  // The client answers on the model it is opened on, as a real one does.
  const h = setup(fakeCrewmate({ model: { provider: LAUNCH_PROVIDER, id: LAUNCH_MODEL } }), {
    accounts,
    routedModel: { provider: LAUNCH_PROVIDER, id: LAUNCH_MODEL },
    alsoServes: ["claude"],
    // Another model has room, so any move that is let through finds one.
    movePick: () => OPUS,
    ...options.extras,
  });
  tasks = h.tasks;
  const dir = mkdtempSync(join(tmpdir(), "infinitary-connector-lane-"));
  dirs.push(dir);
  const lanes = {
    tasks: h.tasks,
    placement: h.supervisor.placement,
    facts: (deviceId: string | null) => selectors.facts(deviceId),
    homeName: () => "ultra",
    atLevel: () => true,
    now: () => LAUNCH_NOW,
  };
  const connector = new Connector({
    dataDir: dir,
    host: {
      note: () => ({}),
      holds: () => new Map(),
      startTask: (task) => h.supervisor.intake.commission(task),
      launchTask: (ask) =>
        launchTaskOn(
          { tasks: h.tasks, placement: h.supervisor.placement, starts: h.supervisor.starts },
          ask,
        ),
      lanes: (ask) => lanesNow(lanes, ask),
      laneOf: (taskId) => taskLane(lanes, taskId),
    },
    raiseCard: () => {},
    withdrawCard: () => {},
  });
  connector.bind(async (channel, args) => {
    if (channel === "inf:tasks:keys") {
      const keys = (args[0] as string[]).map((key) => key.toUpperCase());
      return h.tasks.list().filter((task) => keys.includes((task.key ?? "").toUpperCase()));
    }
    if (channel === "inf:tasks:detail") {
      const record = h.tasks.get(args[0] as string);
      return { key: record?.key, model: record?.model };
    }
    if (channel === "inf:repos:list") return [];
    throw new Error(`unstood channel ${channel}`);
  });
  connector.store.ensure("duet", { abilities: [...CONNECTOR_ABILITIES], grants: [] });
  connector.store.allow("duet", [...CONNECTOR_ABILITIES], []);
  const call = async (name: string, args: unknown) => {
    const reply = await connector.handle(
      "duet",
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    );
    const { result } = JSON.parse(reply);
    const text = result.content[0].text as string;
    const refused = result.isError === true;
    return { refused, text, said: refused ? undefined : JSON.parse(text) };
  };
  const filed = () =>
    h.supervisor.intake.plan({
      title: "Count the open cards",
      intent: { goal: "The number of open cards is known.", userWords: "" },
    });
  const settle = async (taskId: string) => {
    await h.supervisor.starts.startingBehind(taskId);
    return h.tasks.get(taskId);
  };
  return { h, call, filed, settle, picked };
}

const ASK = { title: "Count the open cards", goal: "The number of open cards is known." };
const LANE = { account: "one@example.com", computer: "this-mac", model: LAUNCH_MODEL };

describe("a launch on one account and one model", () => {
  it("starts new work there, pins both and says which allowance it draws on", async () => {
    const { h, call, settle, picked } = connect();
    const answer = await call("new_task", { ...ASK, ...LANE });

    expect(answer.refused, answer.text).toBe(false);
    const [task] = h.tasks.list();
    expect(answer.said).toMatchObject({
      task: task?.key,
      started: "yes",
      lane: {
        account: "Account one <one@example.com> [id one]",
        computer: "this-mac",
        model: FABLE,
        buckets: [
          { name: "session", of: "every model", percent_used: 40 },
          { name: "weekly", of: "every model", percent_used: 53 },
          { name: "Fable weekly", of: "this model", percent_used: 6 },
        ],
      },
    });
    expect(task?.shape).toMatchObject({
      runs_on_ask: "this-mac",
      account_ask: "one",
      override_model_id: FABLE,
      model_ask: FABLE,
    });
    const lines = h.tasks.timeline(task?.id ?? "").map((event) => event.text ?? "");
    expect(lines.find((line) => line.startsWith("Only model:"))).toContain("weekly 53% used");
    expect(await settle(task?.id ?? "")).toMatchObject({
      status: "active",
      accountId: "one",
      model: FABLE,
    });
    expect(picked.map((row) => row.accountId)).toEqual(["one"]);
  });

  it("starts a filed task there with start_task, and records it on the timeline", async () => {
    const { h, call, filed, settle } = connect();
    const task = filed();
    const answer = await call("start_task", { task: task.key, ...LANE });
    expect(answer.said, answer.text).toMatchObject({ start: "yes", lane: { model: FABLE } });
    expect(h.tasks.get(task.id)?.shape).toMatchObject({ account_ask: "one", model_ask: FABLE });
    expect(await settle(task.id)).toMatchObject({ accountId: "one", model: FABLE });
    const line = h.tasks.timeline(task.id).find((event) => event.text?.includes("Only model:"));
    expect(line?.text).toContain("Fable weekly 6% used");
    // Asked again it starts nothing; asked onto another model it is refused.
    expect((await call("start_task", { task: task.key, ...LANE })).said).toMatchObject({
      start: "already",
    });
    const other = await call("start_task", { task: task.key, ...LANE, model: OPUS.id });
    expect(other.refused).toBe(true);
    expect(h.tasks.get(task.id)?.shape?.model_ask).toBe(FABLE);
  });

  it("takes the bucket in plain words, and names the exact model it stands for", async () => {
    for (const model of ["Fable week", "fable's weekly bucket", "Fable 5.2", FABLE]) {
      const { call } = connect();
      const answer = await call("new_task", { ...ASK, ...LANE, model });
      expect(answer.said?.lane?.model, `${model}: ${answer.text}`).toBe(FABLE);
    }
  });

  it("needs the account and the computer beside the model", async () => {
    const { h, call } = connect();
    const { model, computer } = LANE;
    for (const part of [{ model }, { model, computer }]) {
      const answer = await call("new_task", { ...ASK, ...part });
      expect(answer.refused).toBe(true);
      expect(answer.text).toContain("needs account and computer");
    }
    expect(h.tasks.list()).toEqual([]);
  });
});

describe("a lane that cannot serve is refused with what passes, and nothing is filed", () => {
  const cases: [string, Parameters<typeof connect>[0], Record<string, string>, string[]][] = [
    ["a paused account", { one: { enabled: false } }, {}, ["is paused", "account is resumed"]],
    ["a signed-out account", { one: { connected: false } }, {}, ["is signed out"]],
    [
      "a model not offered there",
      {},
      { model: "claude-sonnet-5-6" },
      ["does not serve", LAUNCH_MODEL],
    ],
    [
      "an account that lists no models",
      { facts: { models: [] } },
      {},
      ["has not said which models"],
    ],
    [
      "an account on Only when I say, while it is not Prefer for crew work",
      { facts: { rules: { one: { use: "say", when: [] } } } },
      {},
      ["is skipped by its own Use when rule", "Only when I say"],
    ],
    [
      "a computer out of reach",
      { extras: { machines: ULTRA_OUT_OF_REACH } },
      { computer: "ultra" },
      ["out of reach"],
    ],
  ];
  it.each(cases)("%s", async (_name, options, over, words) => {
    const { h, call, picked } = connect(options);
    const answer = await call("new_task", { ...ASK, ...LANE, ...over });
    expect(answer.refused).toBe(true);
    for (const word of words) expect(answer.text).toContain(word);
    expect(h.tasks.list()).toEqual([]);
    expect(picked).toEqual([]);
  });
});

describe("a pinned task keeps its model", () => {
  async function running() {
    const made = connect();
    const task = made.filed();
    await made.call("start_task", { task: task.key, ...LANE });
    await made.settle(task.id);
    return { ...made, task };
  }

  it("refuses every move to another model, whoever asks and why", async () => {
    const { h, task } = await running();
    for (const ask of [
      { by: "captain" as const, model: `${OPUS.provider}/${OPUS.id}` },
      { by: "captain" as const, level: "high" as const },
      { by: "firstmate" as const },
      { by: "firstmate" as const, carryOn: true as const },
      { by: "firstmate" as const, offRefused: true as const },
    ]) {
      const moved = await h.supervisor.moves.requestMove(task.id, ask);
      expect(moved.ok, JSON.stringify(ask)).toBe(false);
      expect(moved.text).toContain("asked to run on one model");
    }
    expect((await h.supervisor.moves.switchOptions(task.id)).ok).toBe(false);
    expect(h.tasks.get(task.id)).toMatchObject({ model: FABLE, accountId: "one" });
  });

  it("refuses an edit that names another model alone", () => {
    const { h, filed } = connect();
    const task = filed();
    h.tasks.updateFields(
      task.id,
      {
        accountAsk: { ask: "one", words: "only one" },
        laneModel: { model: FABLE, words: "only Fable" },
      },
      "captain",
    );
    expect(() => h.tasks.updateFields(task.id, { model: OPUS.id }, "firstmate")).toThrow(
      "asked to run on one model",
    );
    // Any account clears the whole lane; the model stays named, and can be changed again.
    h.tasks.updateFields(task.id, { accountAsk: { ask: null, words: "any account" } }, "captain");
    expect(h.tasks.get(task.id)?.shape?.model_ask).toBeUndefined();
    expect(h.tasks.updateFields(task.id, { model: OPUS.id }, "firstmate")).toHaveLength(1);
  });

  it("does not start when routing hands it another model", async () => {
    const { h, call, settle } = connect({
      extras: { routeResult: { choice: OPUS, bucket: "high", rule: "R0", named: true } },
    });
    const answer = await call("new_task", { ...ASK, ...LANE });
    const [task] = h.tasks.list();
    expect(answer.refused).toBe(false);
    expect((await settle(task?.id ?? ""))?.status).not.toBe("active");
    expect(h.tasks.get(task?.id ?? "")?.model).not.toBe(`${OPUS.provider}/${OPUS.id}`);
  });
});

describe("usage_lanes", () => {
  it("lists each account and model with its buckets and whether it can start now", async () => {
    const fableWeek = week("model:fable", "Fable weekly", 0);
    const { call } = connect({
      one: { enabled: false },
      facts: {
        windows: { one: null, two: [SESSION, week("seven_day", "weekly", 47), fableWeek] },
      },
    });
    const { said, text } = await call("usage_lanes", {});
    expect(said, text).toBeDefined();
    const [one, two] = said.accounts;
    expect(one).toMatchObject({ computer: "this-mac", account_id: "one", buckets: [] });
    expect(one.models[0]).toMatchObject({
      can_start: "no",
      why: expect.stringContaining("paused"),
    });
    expect(one.unknown.join(" ")).toContain("no allowance reading");
    const fable = two.models.find((row: { model: string }) => row.model === FABLE);
    expect(fable).toMatchObject({
      can_start: "waits",
      own_buckets: [{ name: "Fable weekly", percent_used: 100, spent: true }],
      why: expect.stringContaining("Fable weekly"),
    });
    const opus = two.models.find((row: { model: string }) => row.model.endsWith(OPUS.id));
    expect(opus).toMatchObject({ can_start: "yes", own_buckets: [] });
  });
});

describe("what a pinned task ran on", () => {
  it("is on the task beside what was asked", async () => {
    const { call, filed, settle } = connect();
    const task = filed();
    expect((await call("task", { key: task.key })).said.lane).toBeUndefined();
    await call("start_task", { task: task.key, ...LANE });
    await settle(task.id);
    expect((await call("task", { key: task.key })).said.lane).toMatchObject({
      asked: { account_id: "one", model: FABLE },
      ran_on: { account_id: "one", model: FABLE },
      kept: true,
    });
  });
});
