import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONNECTOR_ABILITIES, CONSENT_KINDS } from "@shared/connector";
import { afterEach, describe, expect, it } from "vitest";
import { fakeCrewmate, fakeCrewTimersEachTest, setup } from "../../../tests/helpers/crewHarness";
import {
  LAUNCH_MODEL,
  LAUNCH_PROVIDER,
  type LaunchFleetFacts,
  launchAccount,
  launchFleet,
} from "../../../tests/helpers/fork_launchFleet";
import { launchTaskOn } from "../orchestrator/fork_launchTask";
import { Connector } from "./connector";

/**
 * The captain's ask: a way to order a launch past an account's gates. A
 * launch with `admin_force`, by the one program the captain gave it, goes past
 * an account's pause, Use on and Use when for that one task, and changes no
 * setting. Over the real crew supervisor, task record and account selectors.
 */

fakeCrewTimersEachTest();

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const PINNED = `${LAUNCH_PROVIDER}/${LAUNCH_MODEL}`;
/** Off, out of every project, Only when I say and at its agent cap. */
const GATED = { enabled: false, useOn: ["some-other-project"] };
const GATES: LaunchFleetFacts = {
  rules: { one: { use: "say", when: [{ k: "agents", max: 1 }] } },
  agents: 5,
  pausedListsNothing: true,
};

function connect(one: Parameters<typeof launchAccount>[1] = GATED) {
  let tasks: { get(taskId: string): unknown } = { get: () => undefined };
  const { accounts, selectors } = launchFleet(
    [launchAccount("one", one), launchAccount("two", { pinned: true })],
    () => tasks,
    GATES,
  );
  const h = setup(fakeCrewmate({ model: { provider: LAUNCH_PROVIDER, id: LAUNCH_MODEL } }), {
    accounts,
    routedModel: { provider: LAUNCH_PROVIDER, id: LAUNCH_MODEL },
    alsoServes: ["claude"],
  });
  tasks = h.tasks;
  const dir = mkdtempSync(join(tmpdir(), "infinitary-connector-force-"));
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
  for (const name of ["duet", "other"]) {
    connector.store.ensure(name, { abilities: [...CONNECTOR_ABILITIES], grants: [] });
    connector.store.allow(name, [...CONNECTOR_ABILITIES], [...CONSENT_KINDS]);
  }
  /** The captain's own edit of the file, the one way admin force is given. */
  const give = (name: string) => {
    const file = join(dir, "connector", "connector.json");
    const kept = JSON.parse(readFileSync(file, "utf8"));
    const services = Object.values(kept.services) as {
      name: string;
      adminForce?: boolean;
      everything?: boolean;
    }[];
    for (const service of services)
      if (service.name === name) service.adminForce = true;
      else service.everything = true;
    writeFileSync(file, JSON.stringify(kept, null, 2));
  };
  const call = async (name: string, args: unknown, service = "duet") => {
    const reply = await connector.handle(
      service,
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
  return { h, call, give, filed, settle, selectors };
}

const ASK = { title: "Count the open cards", goal: "The number of open cards is known." };
const LANE = { account: "one@example.com", computer: "this-mac", model: LAUNCH_MODEL };
const SAID = "force this one onto account one";
const FORCE = { ...LANE, admin_force: true, words: SAID };

describe("admin force", () => {
  it("launches past the pause, Use on, Only when I say and the agent cap, and keeps it", async () => {
    const { h, call, give, settle, selectors } = connect();
    give("duet");
    const answer = await call("new_task", { ...ASK, ...FORCE });
    expect(answer.refused, answer.text).toBe(false);
    expect(answer.said).toMatchObject({ started: "yes", admin_force: true });
    const [task] = h.tasks.list();
    const id = task?.id ?? "";
    expect(task?.shape).toMatchObject({ account_ask: "one", account_force: "one" });
    expect(await settle(id)).toMatchObject({ status: "active", accountId: "one", model: PINNED });
    expect(h.tasks.timeline(id).map((event) => event.text ?? "")).toContainEqual(
      expect.stringContaining(`asked through duet in these words: "${SAID}"`),
    );
    // A later turn keeps the account, and no rule holds the running task.
    const home = selectors.at(null);
    const resumed = await home.reselectForResume(id, "one", {
      provider: LAUNCH_PROVIDER,
      id: LAUNCH_MODEL,
    });
    expect(resumed).toMatchObject({ accountId: "one", changed: false });
    expect(home.ruleAllows("one", id)).toBe(true);
    // No setting changed, and no other work reads the account differently.
    expect(selectors.facts(null)?.accounts.find((row) => row.id === "one")?.enabled).toBe(false);
    expect(home.serving("one")).toBe(false);
    expect(home.serving("one", "some-other-task")).toBe(false);
    expect(home.ruleAllows("one", "some-other-task")).toBe(false);
  });

  it("starts a filed task there with start_task", async () => {
    const { h, call, give, filed, settle } = connect();
    give("duet");
    const task = filed();
    const answer = await call("start_task", { task: task.key, ...FORCE });
    expect(answer.said, answer.text).toMatchObject({ start: "yes", admin_force: true });
    expect(await settle(task.id)).toMatchObject({ accountId: "one", model: PINNED });
    expect(h.tasks.get(task.id)?.shape).toMatchObject({ account_force: "one" });
  });

  it("is off unless asked: the same launch without it is refused", async () => {
    const { h, call, give } = connect();
    give("duet");
    const answer = await call("new_task", { ...ASK, ...LANE });
    expect(answer.refused).toBe(true);
    expect(answer.text).toContain("is paused");
    expect(h.tasks.list()).toEqual([]);
  });

  it("is refused to a program without it, Allow everything and every consent included", async () => {
    const { h, call, give } = connect();
    give("duet");
    const answer = await call("new_task", { ...ASK, ...FORCE }, "other");
    expect(answer.refused).toBe(true);
    expect(answer.text).toContain("does not hold admin force");
    expect(h.tasks.list()).toEqual([]);
  });

  it("needs one exact launch and the captain's words", async () => {
    const { h, call, give } = connect();
    give("duet");
    const answer = await call("new_task", { ...ASK, ...LANE, model: undefined, admin_force: true });
    expect(answer.refused).toBe(true);
    expect(answer.text).toContain("also name model, words");
    expect(h.tasks.list()).toEqual([]);
  });

  it("still refuses a signed-out account", async () => {
    const { h, call, give } = connect({ ...GATED, connected: false });
    give("duet");
    const answer = await call("new_task", { ...ASK, ...FORCE });
    expect(answer.refused).toBe(true);
    expect(answer.text).toContain("is signed out");
    expect(h.tasks.list()).toEqual([]);
  });

  it("is dropped when the task is asked onto another account", async () => {
    const { h, call, give, settle } = connect();
    give("duet");
    await call("new_task", { ...ASK, ...FORCE });
    const [task] = h.tasks.list();
    const id = task?.id ?? "";
    await settle(id);
    h.tasks.updateFields(id, { accountAsk: { ask: null, words: "any" } }, "captain");
    expect(h.tasks.get(id)?.shape?.account_force).toBeUndefined();
  });
});
