import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONNECTOR_ABILITIES, CONSENT_KINDS } from "@shared/connector";
import type { AccountModelRules } from "@shared/fork_accountModels";
import { afterEach, describe, expect, it } from "vitest";
import { fakeCrewmate, fakeCrewTimersEachTest, setup } from "../../../tests/helpers/crewHarness";
import {
  LAUNCH_PROVIDER,
  type LaunchFleetFacts,
  launchAccount,
  launchFleet,
} from "../../../tests/helpers/fork_launchFleet";
import { Connector } from "../connector/connector";
import { launchTaskOn } from "../orchestrator/fork_launchTask";

/**
 * The account model rules against a launch that names its account and model
 * (docs/fork_account-models.md): the rules are hard limits, so a launch onto
 * an account its rule keeps from the named model is refused, with or without
 * the admin force that passes pause, Use on and Use when. Over the real
 * connector, crew supervisor, task record and account selectors.
 */

fakeCrewTimersEachTest();

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const FABLE = "claude-fable-5-2";
const OPUS = "claude-opus-5-6";
const FABLE_FAMILY = `${LAUNCH_PROVIDER}/claude-fable-*`;
/** The captain's first use: account one runs Fable and nothing else, and only it runs Fable. */
const FIRST_USE: AccountModelRules = {
  accounts: { one: [FABLE_FAMILY] },
  only: { [FABLE_FAMILY]: ["one"] },
};
const MODELS = { models: [FABLE, OPUS] };
/** Account one off, out of every project, Only when I say and at its agent cap: everything the force passes. */
const GATED = { enabled: false, useOn: ["some-other-project"] };
const GATES: LaunchFleetFacts = {
  ...MODELS,
  rules: { one: { use: "say", when: [{ k: "agents", max: 1 }] } },
  agents: 5,
};

function connect(
  options: {
    /** Account one behind every gate the force passes; absent, it serves as account two does. */
    gated?: true;
    /** The rules; absent, the captain's first use. */
    modelRules?: AccountModelRules;
    /** The model the crew's router answers; absent, Fable. */
    routed?: string;
  } = {},
) {
  let tasks: { get(taskId: string): unknown } = { get: () => undefined };
  const facts = {
    ...(options.gated ? GATES : MODELS),
    modelRules: options.modelRules ?? FIRST_USE,
  };
  const { accounts, selectors } = launchFleet(
    [launchAccount("one", options.gated ? GATED : {}), launchAccount("two", { pinned: true })],
    () => tasks,
    facts,
  );
  const routed = { provider: LAUNCH_PROVIDER, id: options.routed ?? FABLE };
  const h = setup(fakeCrewmate({ model: routed }), {
    accounts,
    routedModel: routed,
    alsoServes: ["claude"],
  });
  tasks = h.tasks;
  const dir = mkdtempSync(join(tmpdir(), "infinitary-connector-model-rules-"));
  dirs.push(dir);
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
  connector.store.allow("duet", [...CONNECTOR_ABILITIES], [...CONSENT_KINDS]);
  // The captain's own edit of the file, the one way admin force is given.
  const file = join(dir, "connector", "connector.json");
  const kept = JSON.parse(readFileSync(file, "utf8"));
  for (const service of Object.values(kept.services) as { adminForce?: boolean }[])
    service.adminForce = true;
  writeFileSync(file, JSON.stringify(kept, null, 2));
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
  const settle = async (taskId: string) => {
    await h.supervisor.starts.startingBehind(taskId);
    return h.tasks.get(taskId);
  };
  return { h, call, settle, selectors, accounts };
}

const ASK = { title: "Count the open cards", goal: "The number of open cards is known." };
const ON_ONE = { account: "one@example.com", computer: "this-mac" };
const ON_TWO = { account: "two@example.com", computer: "this-mac" };
const FORCE = { admin_force: true, words: "force this one onto that account" };

describe("a launch that names an account and a model its rules forbid together", () => {
  it("is refused with the admin force, which passes every other gate of that account", async () => {
    const { h, call, settle } = connect({ gated: true });
    const refused = await call("new_task", { ...ASK, ...ON_ONE, model: OPUS, ...FORCE });
    expect(refused.refused, refused.text).toBe(true);
    expect(refused.text).toContain(`may run only claude-fable-* by its models rule`);
    expect(refused.text).toContain(`this task names ${OPUS}`);
    expect(refused.text).toContain("No admin_force passes a models rule.");
    expect(refused.text).toContain("app_change allowed-models or model-only-on");
    expect(h.tasks.list()).toEqual([]);
    // The same forced launch on the model the account may run starts there,
    // past its pause, Use on and Use when: the rule alone refused the other.
    const allowed = await call("new_task", { ...ASK, ...ON_ONE, model: FABLE, ...FORCE });
    expect(allowed.refused, allowed.text).toBe(false);
    const [task] = h.tasks.list();
    expect(await settle(task?.id ?? "")).toMatchObject({
      status: "active",
      accountId: "one",
      model: `${LAUNCH_PROVIDER}/${FABLE}`,
    });
  });

  it("is refused for a model kept to another account, forced or not", async () => {
    const { h, call } = connect();
    for (const force of [{}, FORCE]) {
      const answer = await call("new_task", { ...ASK, ...ON_TWO, model: FABLE, ...force });
      expect(answer.refused, answer.text).toBe(true);
      expect(answer.text).toContain("claude-fable-* is kept to another account by its rule");
      expect(answer.text).toContain(`may not run ${FABLE}`);
    }
    expect(h.tasks.list()).toEqual([]);
  });

  it("is refused when a filed task is started there", async () => {
    const { h, call } = connect();
    const task = h.supervisor.intake.plan({
      title: ASK.title,
      intent: { goal: ASK.goal, userWords: "" },
    });
    const answer = await call("start_task", { task: task.key, ...ON_ONE, model: OPUS });
    expect(answer.refused, answer.text).toBe(true);
    expect(answer.text).toContain("may run only claude-fable-* by its models rule");
    // The filed task is as it was: not started, and asked onto no account.
    expect(h.tasks.starts.startAttemptOf(task.id)).toBeUndefined();
    expect(h.tasks.get(task.id)).toMatchObject({ status: "open" });
    expect(h.tasks.get(task.id)?.shape?.account_ask).toBeUndefined();
  });

  it("is refused as a task's own account with a model named for it", () => {
    const { accounts } = connect();
    const ask = (name: string, model: string) =>
      accounts.resolveAsk?.({
        name,
        handle: 'FORK-9 "Count the open cards"',
        taskId: "t1",
        deviceId: null,
        computer: "this computer",
        model,
      });
    expect(ask("one", OPUS)).toMatchObject({
      ok: false,
      why: expect.stringContaining("may run only claude-fable-* by its models rule"),
    });
    expect(ask("two", `${LAUNCH_PROVIDER}/${FABLE}`)).toMatchObject({
      ok: false,
      why: expect.stringContaining("claude-fable-* is kept to another account by its rule"),
    });
    // What the rules allow still passes, so they are no stricter than asked.
    expect(ask("one", FABLE)).toMatchObject({ ok: true, key: "one" });
    expect(ask("two", OPUS)).toMatchObject({ ok: true, key: "two" });
  });

  it("refuses moving started work onto an account that may not run its model", async () => {
    const { h, call, settle } = connect();
    await call("new_task", { ...ASK, ...ON_ONE, model: FABLE });
    const [task] = h.tasks.list();
    const id = task?.id ?? "";
    expect(await settle(id)).toMatchObject({ status: "active", accountId: "one" });
    h.tasks.updateFields(id, { accountAsk: { ask: null, words: "any" } }, "captain");
    const moved = await h.supervisor.moves.switchAccount(id, "two");
    expect(moved.ok).toBe(false);
    expect(JSON.stringify(moved)).toContain("crewmateSwitchModelRule");
    expect(h.tasks.get(id)).toMatchObject({ accountId: "one" });
  });

  it("launches as before while no rule is saved", async () => {
    const { h, call, settle } = connect({
      gated: true,
      modelRules: { accounts: {}, only: {} },
      routed: OPUS,
    });
    const answer = await call("new_task", { ...ASK, ...ON_ONE, model: OPUS, ...FORCE });
    expect(answer.refused, answer.text).toBe(false);
    const [task] = h.tasks.list();
    expect(await settle(task?.id ?? "")).toMatchObject({
      accountId: "one",
      model: `${LAUNCH_PROVIDER}/${OPUS}`,
    });
  });
});
