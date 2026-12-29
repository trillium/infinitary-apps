import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONNECTOR_ABILITIES, type ConnectorAbility } from "@shared/connector";
import { afterEach, describe, expect, it } from "vitest";
import { fakeCrewmate, fakeCrewTimersEachTest, setup } from "../../../tests/helpers/crewHarness";
import { Connector } from "./connector";

/**
 * docs/connector.md, "Starting a task": `new_task` over the real crew
 * supervisor and task record. Source: the captain asked for "an MCP tool
 * that actually launches agents as if it was coming from" Infinitary itself.
 */

fakeCrewTimersEachTest();

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const REPOS = [
  { id: "personal-1", name: "Personal", kind: "personal" },
  { id: "missing-1", name: "Harbour", kind: "project" },
];

function connect(abilities: ConnectorAbility[] = [...CONNECTOR_ABILITIES]) {
  const h = setup(fakeCrewmate());
  const dir = mkdtempSync(join(tmpdir(), "infinitary-connector-new-task-"));
  dirs.push(dir);
  const connector = new Connector({
    dataDir: dir,
    host: {
      note: () => ({}),
      holds: () => new Map(),
      startTask: (task) => h.supervisor.intake.commission(task),
    },
    raiseCard: () => {},
    withdrawCard: () => {},
  });
  connector.bind(async (channel, args) => {
    if (channel === "inf:repos:list") return REPOS;
    if (channel === "inf:tasks:detail") return h.tasks.get(args[0] as string);
    throw new Error(`unstood channel ${channel}`);
  });
  connector.store.ensure("svc", { abilities, grants: [] });
  connector.store.allow("svc", abilities, []);
  const rpc = async (method: string, params: unknown = {}) =>
    JSON.parse(
      await connector.handle("svc", JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })),
    ).result;
  const call = async (args: unknown) => {
    const result = await rpc("tools/call", { name: "new_task", arguments: args });
    return { refused: result.isError === true, text: result.content[0].text as string };
  };
  return { h, rpc, call };
}

const ASK = { title: "Count the open cards", goal: "The number of open cards is known." };

describe("new_task", () => {
  it("records a task, starts a crewmate on it and answers with its key", async () => {
    const { h, call } = connect();
    const answer = await call({
      ...ASK,
      words: "How many cards are open?",
      constraints: ["Leave closed cards out"],
      read_only: true,
      priority: 1,
    });

    expect(answer.refused).toBe(false);
    const [task, ...others] = h.tasks.list();
    expect(others).toEqual([]);
    expect(JSON.parse(answer.text)).toEqual({ task: task?.key, started: "yes" });
    expect(task).toMatchObject({ title: ASK.title, priority: 1 });
    expect(task?.intent).toMatchObject({
      goal: ASK.goal,
      userWords: "How many cards are open?",
      constraints: [
        { kind: "read-only" },
        { kind: "free", text: "Leave closed cards out" },
        { kind: "free", text: expect.stringContaining("connected program svc") },
      ],
    });
    await h.supervisor.starts.startingBehind(task?.id ?? "");
    expect(h.tasks.get(task?.id ?? "")?.status).toBe("active");
  });

  it("starts nothing for a project it does not know, and names the ones it does", async () => {
    const { h, call } = connect();
    const answer = await call({ ...ASK, project: "Harbor" });
    expect(answer).toMatchObject({ refused: true, text: expect.stringContaining("Harbour") });
    expect(answer.text).not.toContain("Personal");
    expect(h.tasks.list()).toEqual([]);
  });

  it("passes on the crew's own refusal, with nothing recorded", async () => {
    const { h, call } = connect();
    const answer = await call({ ...ASK, project: "harbour" });
    expect(answer).toMatchObject({ refused: true, text: expect.stringContaining("missing-1") });
    expect(h.tasks.list()).toEqual([]);
  });

  it("runs the task on the computer the program names", async () => {
    const { h, call } = connect();
    const answer = await call({ ...ASK, computer: "this-mac" });
    expect(answer.refused).toBe(false);
    const [task] = h.tasks.list();
    expect(task?.shape).toMatchObject({ runs_on_ask: "this-mac" });
  });

  it("follows the project's own Runs on when the computer is left out or named project", async () => {
    const { h, call } = connect();
    expect((await call(ASK)).refused).toBe(false);
    expect(
      (await call({ ...ASK, title: "Count the closed cards", computer: "project" })).refused,
    ).toBe(false);
    for (const task of h.tasks.list()) expect(task.shape?.runs_on_ask).toBeUndefined();
  });

  it("starts nothing on a computer it does not know", async () => {
    const { h, call } = connect();
    const answer = await call({ ...ASK, computer: "no-such-computer" });
    expect(answer).toMatchObject({
      refused: true,
      text: expect.stringContaining("Nothing was spawned"),
    });
    expect(h.tasks.list()).toEqual([]);
  });

  it("refuses a title past a task's room before anything starts", async () => {
    const { h, call } = connect();
    expect((await call({ ...ASK, title: "x".repeat(65) })).refused).toBe(true);
    expect(h.tasks.list()).toEqual([]);
  });

  it("is served only to a program allowed to run tasks", async () => {
    const { h, rpc, call } = connect(["read", "talk"]);
    const { tools } = await rpc("tools/list");
    expect(tools.map((tool: { name: string }) => tool.name)).not.toContain("new_task");
    expect(await call(ASK)).toMatchObject({
      refused: true,
      text: expect.stringContaining("not allowed to run"),
    });
    expect(h.tasks.list()).toEqual([]);
  });
});
