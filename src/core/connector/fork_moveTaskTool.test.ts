import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONNECTOR_ABILITIES, CONSENT_KINDS } from "@shared/connector";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  endTurn,
  fakeCrewmate,
  fakeCrewTimersEachTest,
  setup,
} from "../../../tests/helpers/crewHarness";
import {
  LAUNCH_MODEL,
  LAUNCH_PROVIDER,
  type LaunchFleetFacts,
  launchAccount,
  launchFleet,
} from "../../../tests/helpers/fork_launchFleet";
import { connectorTaskMoves } from "../orchestrator/fork_moveStartedTask";
import { Connector } from "./connector";

/**
 * The captain's ask: "it should go onto account one with Fable on the
 * Ultra", of work that had already started, and "I want the force to pass
 * that limit" of the account's agent cap. A connected program calls
 * `move_task` over the real crew supervisor, task record and account
 * selectors, wired as the core wires them (`connectorTaskMoves`).
 */

fakeCrewTimersEachTest();

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const FABLE = { provider: LAUNCH_PROVIDER, id: LAUNCH_MODEL };
const OPUS = { provider: LAUNCH_PROVIDER, id: "claude-opus-5-6" };
const key = (model: { provider: string; id: string }) => `${model.provider}/${model.id}`;
const MODELS = [FABLE.id, OPUS.id];
/** Account one at its agent cap: its Use when rule skips every task. */
const CAPPED: LaunchFleetFacts = {
  models: MODELS,
  rules: { one: { use: "rules", when: [{ k: "agents", max: 1 }] } },
  agents: 5,
};

function connect(
  options: {
    one?: Parameters<typeof launchAccount>[1];
    facts?: LaunchFleetFacts;
    /** The model the task starts on; the move's router then picks whichever model the move names. */
    startsOn?: { provider: string; id: string };
    /** The model its reopened conversation answers on, as a real client answers on the one it is opened on. */
    reopensOn?: { provider: string; id: string };
  } = {},
) {
  let tasks: { get(taskId: string): unknown } = { get: () => undefined };
  const startsOn = options.startsOn ?? FABLE;
  const { accounts, selectors } = launchFleet(
    [launchAccount("one", options.one), launchAccount("two", { pinned: true })],
    () => tasks,
    options.facts ?? { models: MODELS },
  );
  const first = fakeCrewmate({ model: startsOn });
  const reopened = fakeCrewmate({ model: options.reopensOn ?? startsOn });
  const h = setup(first, {
    accounts,
    routedModel: startsOn,
    alsoServes: ["claude"],
    crewmates: [reopened],
    movePick: (shape) =>
      MODELS.map((id) => ({ provider: LAUNCH_PROVIDER, id })).find(
        (model) => shape.override_model_id === key(model),
      ),
  });
  tasks = h.tasks;
  const dir = mkdtempSync(join(tmpdir(), "infinitary-connector-move-task-"));
  dirs.push(dir);
  const connector = new Connector({
    dataDir: dir,
    host: {
      note: () => ({}),
      holds: () => new Map(),
      ...connectorTaskMoves(h.tasks, h.supervisor),
    },
    raiseCard: () => {},
    withdrawCard: () => {},
  });
  connector.bind(async (channel, args) => {
    if (channel === "inf:tasks:keys") {
      const keys = (args[0] as string[]).map((one) => one.toUpperCase());
      return h.tasks.list().filter((task) => keys.includes((task.key ?? "").toUpperCase()));
    }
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
    for (const service of Object.values(kept.services) as { name: string; adminForce?: boolean }[])
      if (service.name === name) service.adminForce = true;
    writeFileSync(file, JSON.stringify(kept, null, 2));
  };
  const call = async (args: unknown, service = "duet") => {
    const reply = await connector.handle(
      service,
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "move_task", arguments: args },
      }),
    );
    const { result } = JSON.parse(reply);
    const text = result.content[0].text as string;
    const refused = result.isError === true;
    return { refused, text, said: refused ? undefined : JSON.parse(text) };
  };
  /** A task started as any task starts, which takes account two, and idle after its first turn. */
  const started = async () => {
    const { taskId, started: began } = await h.supervisor.intake.commission({
      title: "Count the open cards",
      intent: { goal: "The number of open cards is known.", userWords: "" },
    });
    await began;
    await vi.waitFor(() => expect(first.promptCalls).toHaveLength(1));
    await endTurn(first, taskId, "Counted so far.");
    const record = h.tasks.get(taskId);
    expect(record).toMatchObject({ status: "active", accountId: "two", model: key(startsOn) });
    return { id: taskId, key: record?.key ?? "" };
  };
  return { h, call, give, started, selectors, first, reopened };
}

const ON_ONE = { account: "one@example.com", computer: "this-mac" };
const SAID = "I want the force to pass that limit";

describe("move_task", () => {
  it("moves started work to the named account, reopens it and says its crewmate is working", async () => {
    const { h, call, started, reopened } = connect();
    const task = await started();
    h.inbox.enqueue(task.id, "Carry on with the count.");

    const answer = await call({ task: task.key, ...ON_ONE });

    expect(answer.refused, answer.text).toBe(false);
    expect(answer.said).toMatchObject({
      task: task.key,
      moved: "yes",
      agent: "working",
      account: "Account one <one@example.com> [id one]",
      computer: "this-mac",
      model: key(FABLE),
    });
    expect(h.tasks.get(task.id)).toMatchObject({ status: "active", accountId: "one" });
    expect(h.tasks.get(task.id)?.shape).toMatchObject({ account_ask: "one" });
    expect(h.tasks.get(task.id)?.shape?.model_ask).toBeUndefined();
    expect(h.sessionSpecs.at(-1)?.binding).toMatchObject({ accountId: "one" });
    await vi.waitFor(() =>
      expect(reopened.promptCalls.join("\n")).toContain("Carry on with the count."),
    );
  });

  it("says idle when the conversation reopened and nothing waits on its lane", async () => {
    const { call, started } = connect();
    const task = await started();
    const answer = await call({ task: task.key, ...ON_ONE });
    expect(answer.said, answer.text).toMatchObject({ moved: "yes", agent: "idle" });
  });

  it("moves it to the named model of that account and pins it to both", async () => {
    const { h, call, started } = connect({ startsOn: OPUS, reopensOn: FABLE });
    const task = await started();

    const answer = await call({ task: task.key, ...ON_ONE, model: "Fable" });

    expect(answer.refused, answer.text).toBe(false);
    expect(answer.said).toMatchObject({ moved: "yes", model: key(FABLE) });
    expect(answer.said.lane).toMatchObject({ model: key(FABLE), computer: "this-mac" });
    expect(h.tasks.get(task.id)).toMatchObject({ accountId: "one", model: key(FABLE) });
    expect(h.tasks.get(task.id)?.shape).toMatchObject({
      account_ask: "one",
      model_ask: key(FABLE),
    });
    expect(h.sessionSpecs.at(-1)?.binding).toMatchObject({ accountId: "one" });
    expect(h.sessionSpecs.at(-1)?.model).toMatchObject(FABLE);
  });

  it("waits for the turn's end when its crewmate is mid-turn, and moves it then", async () => {
    const { h, call, started, first } = connect();
    const task = await started();
    h.inbox.enqueue(task.id, "Count the closed cards too.");
    h.supervisor.watch.deliverLane(task.id);
    await vi.waitFor(() => expect(first.promptCalls).toHaveLength(2));
    const sessions = h.sessionSpecs.length;

    const answer = await call({ task: task.key, ...ON_ONE });

    expect(answer.said, answer.text).toMatchObject({ moved: "after_turn", agent: "working" });
    expect(h.tasks.get(task.id)).toMatchObject({ accountId: "two" });
    expect(h.tasks.get(task.id)?.shape).toMatchObject({ account_ask: "one" });
    expect(h.sessionSpecs).toHaveLength(sessions);

    await endTurn(first, task.id, "Counted both.");
    await vi.waitFor(() => expect(h.tasks.get(task.id)?.accountId).toBe("one"));
    expect(h.sessionSpecs.at(-1)?.binding).toMatchObject({ accountId: "one" });
  });

  it("moves a mid-turn task to the named model at its turn's end, and a second call pins it", async () => {
    const { h, call, started, first } = connect({ startsOn: OPUS, reopensOn: FABLE });
    const task = await started();
    h.inbox.enqueue(task.id, "Count the closed cards too.");
    h.supervisor.watch.deliverLane(task.id);
    await vi.waitFor(() => expect(first.promptCalls).toHaveLength(2));

    const answer = await call({ task: task.key, ...ON_ONE, model: "Fable" });

    expect(answer.said, answer.text).toMatchObject({ moved: "after_turn", agent: "working" });
    expect(h.tasks.get(task.id)).toMatchObject({ accountId: "two", model: key(OPUS) });
    expect(h.tasks.get(task.id)?.shape?.model_ask).toBeUndefined();

    await endTurn(first, task.id, "Counted both.");
    await vi.waitFor(() =>
      expect(h.tasks.get(task.id)).toMatchObject({ accountId: "one", model: key(FABLE) }),
    );
    const again = await call({ task: task.key, ...ON_ONE, model: "Fable" });
    expect(again.said, again.text).toMatchObject({ moved: "already", model: key(FABLE) });
    expect(h.tasks.get(task.id)?.shape).toMatchObject({
      account_ask: "one",
      model_ask: key(FABLE),
    });
  });

  it("answers already for a task on that account, and asks it to stay", async () => {
    const { h, call, started } = connect();
    const task = await started();
    const sessions = h.sessionSpecs.length;
    const answer = await call({ task: task.key, account: "two@example.com", computer: "this-mac" });
    expect(answer.said, answer.text).toMatchObject({ moved: "already" });
    expect(h.tasks.get(task.id)?.shape).toMatchObject({ account_ask: "two" });
    expect(h.sessionSpecs).toHaveLength(sessions);
  });

  describe("a refusal changes nothing", () => {
    const cases: [string, Parameters<typeof connect>[0], Record<string, unknown>, string[]][] = [
      [
        "an unknown account",
        {},
        { account: "nobody@example.com" },
        ["no account on", "one@example.com"],
      ],
      [
        "a paused account",
        { one: { enabled: false } },
        {},
        ["is paused", "no other account or computer was chosen"],
      ],
      ["a signed-out account", { one: { connected: false } }, {}, ["is signed out"]],
      [
        "an account whose rule skips the task",
        { facts: CAPPED },
        {},
        ["skipped by its own Use when rule"],
      ],
      [
        "a model the account does not list",
        {},
        { model: "claude-sonnet-5-6" },
        ["does not serve claude-sonnet-5-6"],
      ],
      ["another computer", {}, { computer: "automatic" }, ["only on the computer it runs on"]],
    ];
    it.each(cases)("%s", async (_name, options, over, words) => {
      const { h, call, started } = connect(options);
      const task = await started();
      const sessions = h.sessionSpecs.length;
      const before = h.tasks.get(task.id);

      const answer = await call({ task: task.key, ...ON_ONE, ...over });

      expect(answer.refused, answer.text).toBe(true);
      for (const word of words) expect(answer.text).toContain(word);
      expect(answer.text).toContain("Nothing changed");
      const now = h.tasks.get(task.id);
      expect(now).toMatchObject({ accountId: "two", model: before?.model });
      expect(now?.shape).toEqual(before?.shape);
      expect(h.sessionSpecs).toHaveLength(sessions);
    });

    it("a task that has not started", async () => {
      const { h, call } = connect();
      const task = h.supervisor.intake.plan({
        title: "Count the open cards",
        intent: { goal: "The number of open cards is known.", userWords: "" },
      });
      const answer = await call({ task: task.key, ...ON_ONE });
      expect(answer.refused).toBe(true);
      expect(answer.text).toContain("only started work moves");
      expect(answer.text).toContain("start_task");
      expect(h.tasks.get(task.id)?.shape?.account_ask).toBeUndefined();
    });

    it("a move the engine refuses after the ask was written takes the ask back", async () => {
      const { h, call, started } = connect();
      const task = await started();
      const before = h.tasks.get(task.id)?.shape;
      const switched = vi.spyOn(h.supervisor.moves, "switchAccount").mockResolvedValue({
        ok: false,
        said: { m: "crewmateSwitchNoModel", a: { task: "it" } },
      } as never);

      const answer = await call({ task: task.key, ...ON_ONE });

      expect(switched).toHaveBeenCalledWith(task.id, "one", { queueIfBusy: true });
      expect(answer.refused).toBe(true);
      expect(answer.text).toContain("Nothing changed");
      expect(h.tasks.get(task.id)?.shape).toEqual(before);
      expect(h.tasks.get(task.id)?.accountId).toBe("two");
    });
  });

  describe("admin force", () => {
    const FORCE = { ...ON_ONE, model: LAUNCH_MODEL, admin_force: true, words: SAID };

    it("moves that one task past the account's agent cap and changes no setting", async () => {
      const { h, call, give, started, selectors } = connect({ facts: CAPPED });
      give("duet");
      const task = await started();

      const answer = await call({ task: task.key, ...FORCE });

      expect(answer.refused, answer.text).toBe(false);
      expect(answer.said).toMatchObject({ moved: "yes", admin_force: true, model: key(FABLE) });
      expect(h.tasks.get(task.id)).toMatchObject({ accountId: "one", model: key(FABLE) });
      expect(h.tasks.get(task.id)?.shape).toMatchObject({
        account_ask: "one",
        account_force: "one",
        model_ask: key(FABLE),
      });
      expect(h.tasks.timeline(task.id).map((event) => event.text ?? "")).toContainEqual(
        expect.stringContaining(`asked through duet in these words: "${SAID}"`),
      );
      // A later turn keeps the account, and the cap still skips every other task.
      const home = selectors.at(null);
      expect(await home.reselectForResume(task.id, "one", FABLE)).toMatchObject({
        accountId: "one",
        changed: false,
      });
      expect(home.ruleAllows("one", task.id)).toBe(true);
      expect(home.ruleAllows("one", "some-other-task")).toBe(false);
      expect(selectors.facts(null)?.accounts.find((row) => row.id === "one")?.enabled).toBe(true);
    });

    it("is refused to a program the captain did not give it to, and nothing changes", async () => {
      const { h, call, give, started } = connect({ facts: CAPPED });
      give("duet");
      const task = await started();
      const before = h.tasks.get(task.id)?.shape;
      const answer = await call({ task: task.key, ...FORCE }, "other");
      expect(answer.refused).toBe(true);
      expect(answer.text).toContain("Nothing was moved. other does not hold admin force");
      expect(h.tasks.get(task.id)?.shape).toEqual(before);
      expect(h.tasks.get(task.id)?.accountId).toBe("two");
    });

    it("needs the model and the captain's words", async () => {
      const { call, give, started } = connect({ facts: CAPPED });
      give("duet");
      const task = await started();
      const answer = await call({ task: task.key, ...ON_ONE, admin_force: true });
      expect(answer.refused).toBe(true);
      expect(answer.text).toContain("also name model, words");
    });
  });
});
