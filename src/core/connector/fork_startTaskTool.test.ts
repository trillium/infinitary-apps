import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONNECTOR_ABILITIES, type ConnectorAbility } from "@shared/connector";
import { afterEach, describe, expect, it } from "vitest";
import { fakeCrewmate, fakeCrewTimersEachTest, setup } from "../../../tests/helpers/crewHarness";
import {
  LAUNCH_MODEL,
  LAUNCH_PROVIDER,
  launchAccount,
  launchFleet,
  ULTRA_OUT_OF_REACH,
} from "../../../tests/helpers/fork_launchFleet";
import { launchTaskOn } from "../orchestrator/fork_launchTask";
import { Connector } from "./connector";

/**
 * The captain's ask (fable-cw5.53): "launch X task on Y account on Z
 * machine", then "Yes, launch from Duet". Claude Duet calls `start_task`
 * with the task, the account and the computer, over the real crew
 * supervisor, task record and account selectors, wired as the core wires
 * them (`launchTaskOn`).
 */

fakeCrewTimersEachTest();

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// Account two holds Prefer for crew work and has more room: any other task takes it.
function connect(
  options: {
    one?: Parameters<typeof launchAccount>[1];
    machines?: boolean;
    abilities?: ConnectorAbility[];
  } = {},
) {
  let tasks: { get(taskId: string): unknown } = { get: () => undefined };
  const { accounts, picked } = launchFleet(
    [launchAccount("one", options.one), launchAccount("two", { pinned: true })],
    () => tasks,
  );
  const h = setup(fakeCrewmate(), {
    accounts,
    routedModel: { provider: LAUNCH_PROVIDER, id: LAUNCH_MODEL },
    alsoServes: ["claude"],
    ...(options.machines ? { machines: ULTRA_OUT_OF_REACH } : {}),
  });
  tasks = h.tasks;
  const dir = mkdtempSync(join(tmpdir(), "infinitary-connector-start-task-"));
  dirs.push(dir);
  const connector = new Connector({
    dataDir: dir,
    host: {
      note: () => ({}),
      holds: () => new Map(),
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
    throw new Error(`unstood channel ${channel}`);
  });
  const abilities = options.abilities ?? [...CONNECTOR_ABILITIES];
  connector.store.ensure("duet", { abilities, grants: [] });
  connector.store.allow("duet", abilities, []);
  const rpc = async (method: string, params: unknown = {}) =>
    JSON.parse(
      await connector.handle("duet", JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })),
    ).result;
  const call = async (args: unknown) => {
    const result = await rpc("tools/call", { name: "start_task", arguments: args });
    return { refused: result.isError === true, text: result.content[0].text as string };
  };
  /** A task filed and not started, as the first mate's create_task files one. */
  const filed = (title = "Count the open cards") =>
    h.supervisor.intake.plan({
      title,
      intent: { goal: "The number of open cards is known.", userWords: "" },
    });
  const settle = async (taskId: string) => {
    await h.supervisor.starts.startingBehind(taskId);
    return h.tasks.get(taskId);
  };
  return { h, rpc, call, filed, settle, picked };
}

const ON_ONE = { account: "one@example.com", computer: "this-mac" };

describe("start_task", () => {
  it("starts the task on that account of that computer and records both asks", async () => {
    const { h, call, filed, settle, picked } = connect();
    const task = filed();
    const answer = await call({ task: task.key, ...ON_ONE });

    expect(answer.refused).toBe(false);
    expect(JSON.parse(answer.text)).toMatchObject({
      task: task.key,
      start: "yes",
      account: "Account one <one@example.com> [id one]",
      computer: "this-mac",
    });
    expect(h.tasks.get(task.id)?.shape).toMatchObject({
      runs_on_ask: "this-mac",
      account_ask: "one",
    });
    expect(await settle(task.id)).toMatchObject({ status: "active", accountId: "one" });
    // Never swapped for the preferred account with more room.
    expect(picked.filter((row) => row.taskId === task.id).map((row) => row.accountId)).toEqual([
      "one",
    ]);
    expect(h.tasks.list()).toHaveLength(1);
  });

  it("refuses a paused account with what passes, and neither pins nor starts the task", async () => {
    const { h, call, filed, picked } = connect({ one: { enabled: false } });
    const task = filed();
    const answer = await call({ task: task.key, ...ON_ONE });

    expect(answer.refused).toBe(true);
    expect(answer.text).toContain(`${task.key} "Count the open cards" was not put on that account`);
    expect(answer.text).toContain("is paused");
    expect(answer.text).toContain("no other account or computer was chosen");
    expect(answer.text).toContain("It passes once that account is resumed");
    const now = h.tasks.get(task.id);
    expect(now?.status).toBe("open");
    expect(now?.shape?.account_ask).toBeUndefined();
    expect(now?.shape?.runs_on_ask).toBeUndefined();
    expect(h.tasks.starts.startAttemptOf(task.id)).toBeUndefined();
    expect(picked).toEqual([]);
  });

  it("refuses a computer it does not know, and one out of reach, and changes nothing", async () => {
    const { h, call, filed, picked } = connect({ machines: true });
    const task = filed();
    const unknown = await call({ task: task.key, account: "one@example.com", computer: "nowhere" });
    expect(unknown.refused).toBe(true);
    expect(unknown.text).toContain("was not started");
    expect(unknown.text).toContain("no other computer or account was chosen");

    const offline = await call({ task: task.key, account: "one@example.com", computer: "ultra" });
    expect(offline.refused).toBe(true);
    expect(offline.text).toContain("ultra is out of reach now");
    expect(offline.text).toContain("no other computer or account was chosen");

    const now = h.tasks.get(task.id);
    expect(now?.status).toBe("open");
    expect(now?.shape?.account_ask).toBeUndefined();
    expect(now?.shape?.runs_on_ask).toBeUndefined();
    expect(picked).toEqual([]);
  });

  it("refuses a task that has started, says what passes, and leaves it where it runs", async () => {
    const { h, call, settle } = connect();
    const { taskId } = await h.supervisor.intake.commission({
      title: "Count the closed cards",
      intent: { goal: "The number of closed cards is known.", userWords: "" },
    });
    const started = await settle(taskId);
    expect(started).toMatchObject({ status: "active", accountId: "two" });

    const answer = await call({ task: started?.key, ...ON_ONE });
    expect(answer.refused).toBe(true);
    expect(answer.text).toContain("has started");
    expect(answer.text).toContain("This passes only for a task that has not started");
    expect(answer.text).toContain("file it anew with account and computer named");
    const now = h.tasks.get(taskId);
    expect(now).toMatchObject({ status: "active", accountId: "two" });
    expect(now?.shape?.account_ask).toBeUndefined();
  });

  it("answers already for a repeated call, and starts nothing a second time", async () => {
    const { h, call, filed, settle, picked } = connect();
    const task = filed();
    expect((await call({ task: task.key, ...ON_ONE })).refused).toBe(false);
    // Asked again while the first start still runs behind its answer, and again once it has started.
    const during = await call({ task: task.key, ...ON_ONE });
    expect(await settle(task.id)).toMatchObject({ status: "active", accountId: "one" });
    const after = await call({ task: task.key, account: "Account one", computer: "this-mac" });

    for (const again of [during, after]) {
      expect(again.refused).toBe(false);
      expect(JSON.parse(again.text)).toMatchObject({ task: task.key, start: "already" });
    }
    expect(h.tasks.list()).toHaveLength(1);
    expect(picked.filter((row) => row.taskId === task.id)).toHaveLength(1);
    expect(h.tasks.get(task.id)).toMatchObject({ status: "active", accountId: "one" });
  });

  it("never swaps a pinned, started task onto another account named later", async () => {
    const { h, call, filed, settle } = connect();
    const task = filed();
    await call({ task: task.key, ...ON_ONE });
    await settle(task.id);
    const answer = await call({ task: task.key, account: "two@example.com", computer: "this-mac" });
    expect(answer.refused).toBe(true);
    expect(answer.text).toContain("this one is asked onto one");
    expect(h.tasks.get(task.id)).toMatchObject({ accountId: "one", shape: { account_ask: "one" } });
  });

  it("refuses a key that names no task", async () => {
    const { call } = connect();
    expect((await call({ task: "NOPE-1", ...ON_ONE })).refused).toBe(true);
  });

  it("is served only to a program allowed to run tasks", async () => {
    const { h, rpc, call, filed } = connect({ abilities: ["read", "talk"] });
    const task = filed();
    const { tools } = await rpc("tools/list");
    expect(tools.map((tool: { name: string }) => tool.name)).not.toContain("start_task");
    expect(await call({ task: task.key, ...ON_ONE })).toMatchObject({
      refused: true,
      text: expect.stringContaining("not allowed to run"),
    });
    expect(h.tasks.get(task.id)?.status).toBe("open");
  });
});
