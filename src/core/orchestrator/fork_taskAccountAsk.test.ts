import { describe, expect, it, vi } from "vitest";
import { freshDatabase } from "../../../tests/helpers/database";
import type { AccountAskAnswer, AccountAskInput } from "../computers/fork_launchOn";
import { createTaskTools, type TaskToolsDelegate } from "../pi/taskTools";
import { piToolsOf } from "../pi/toolSpec";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { type AccountSwitchDeps, switchTaskAccount } from "./accountSwitch";
import {
  computerMoveLeavesAccountAsk,
  runsOnLeavesAccountAsk,
  taskAccountAsk,
} from "./fork_taskAccountAsk";

/**
 * "Launch X task on Y account on Z machine" (fable-cw5.53) as the first
 * mate asks it: update_task with account, runs_on and start_now. The task,
 * the computer and the account are each named and checked before anything
 * is written; the ask is kept on the task's record; and a move never takes
 * the task off its account by itself.
 */

const KEY = "one@ultra";

function asking(
  shape: Record<string, unknown> = {},
  over: {
    ready?: boolean;
    runsOnRefusal?: (taskId: string, ask: string | null) => string | undefined;
    resolveAsk?: (input: AccountAskInput) => AccountAskAnswer;
  } = {},
) {
  const resolveAsk = vi.fn(
    over.resolveAsk ?? ((): AccountAskAnswer => ({ ok: true, key: KEY, label: "Account one" })),
  );
  const runsOnRefusal = vi.fn(over.runsOnRefusal ?? (() => undefined));
  const options = {
    tasks: { get: () => ({ id: "t1", key: "FORK-9", title: "Build it", shape }) },
    accounts: { resolveAsk },
    machines: { nameOf: (id: string) => `the ${id}`, ready: () => over.ready ?? true },
  } as unknown as Parameters<typeof taskAccountAsk>[0];
  const ask = (input: { runsOn?: string | null; model?: string } = {}) =>
    taskAccountAsk(options, runsOnRefusal, {
      taskId: "t1",
      name: "one@example.com",
      runsOn: input.runsOn,
      ...(input.model ? { model: input.model } : {}),
    });
  return { ask, resolveAsk, runsOnRefusal };
}

describe("launching a task on a named account of a named computer", () => {
  it("checks the account on the computer the same call names, with the task's model", () => {
    const { ask, resolveAsk } = asking({ override_model_id: "claude-fable-5-2" });
    expect(ask({ runsOn: "ultra" })).toEqual({ ok: true, key: KEY, label: "Account one" });
    expect(resolveAsk).toHaveBeenCalledWith({
      name: "one@example.com",
      handle: 'FORK-9 "Build it"',
      taskId: "t1",
      deviceId: "ultra",
      computer: "the ultra",
      model: "claude-fable-5-2",
    });
  });

  it("reads the task's own Runs on when the call names no computer, and this-mac as the home", () => {
    const { ask, resolveAsk } = asking({ runs_on_ask: "this-mac" });
    expect(ask().ok).toBe(true);
    expect(resolveAsk).toHaveBeenCalledWith(expect.objectContaining({ deviceId: null }));
  });

  it("refuses when no one computer is named, since an account is one computer's own", () => {
    for (const runsOn of [undefined, null, "automatic"]) {
      const { ask, resolveAsk } = asking();
      const answer = ask({ runsOn });
      expect(answer).toMatchObject({
        ok: false,
        refused: expect.stringContaining("needs its computer named too"),
      });
      expect(resolveAsk).not.toHaveBeenCalled();
    }
  });

  it("refuses an unknown computer or a started task by the Runs on rule, and reads no account", () => {
    const { ask, resolveAsk } = asking(
      {},
      { runsOnRefusal: () => "No computer that runs work has that deviceId." },
    );
    expect(ask({ runsOn: "nowhere" })).toEqual({
      ok: false,
      refused: "No computer that runs work has that deviceId.",
    });
    expect(resolveAsk).not.toHaveBeenCalled();
  });

  it("refuses a computer out of reach, and chooses no other computer", () => {
    const { ask, resolveAsk } = asking({}, { ready: false });
    const answer = ask({ runsOn: "ultra" });
    expect(answer).toMatchObject({
      ok: false,
      refused: expect.stringContaining("the ultra is out of reach now"),
    });
    expect(answer.ok ? "" : answer.refused).toContain("no other computer or account was chosen");
    expect(resolveAsk).not.toHaveBeenCalled();
  });

  it("passes a paused account's refusal on as it stands", () => {
    const refused = 'FORK-9 "Build it" was not put on that account: Account one is paused.';
    const { ask } = asking({}, { resolveAsk: () => ({ ok: false, refused }) });
    expect(ask({ runsOn: "ultra" })).toEqual({ ok: false, refused });
  });
});

describe("update_task account", () => {
  function toolset() {
    const update = vi.fn(() => ({ text: "Updated FORK-9", ok: true }));
    const startNow = vi.fn(async () => 'Started FORK-9 "Build it".');
    const delegate = { update, startNow } as unknown as TaskToolsDelegate;
    const tools = piToolsOf(createTaskTools(delegate)) as unknown as {
      name: string;
      execute: (id: string, params: Record<string, unknown>) => Promise<unknown>;
    }[];
    return { update, startNow, tool: tools.find((tool) => tool.name === "update_task") };
  }

  it("passes the task, the account and the computer the captain named, then starts it", async () => {
    const { update, startNow, tool } = toolset();
    await tool?.execute("launch", {
      task: "FORK-9",
      account: " one@example.com ",
      runs_on: "ultra",
      start_now: true,
    });
    expect(update).toHaveBeenLastCalledWith({
      task: "FORK-9",
      runsOn: "ultra",
      account: "one@example.com",
    });
    expect(startNow).toHaveBeenCalledWith(expect.objectContaining({ task: "FORK-9" }));
  });

  it("passes any as a reset to whichever account serves", async () => {
    const { update, tool } = toolset();
    await tool?.execute("reset", { task: "FORK-9", account: "any" });
    expect(update).toHaveBeenLastCalledWith({ task: "FORK-9", account: null });
  });
});

describe("a refused launch", () => {
  it("starts nothing when the account or the computer was refused", async () => {
    const update = vi.fn(() => ({ text: "Account one on ultra is paused.", ok: false }));
    const startNow = vi.fn(async () => "Started");
    const tools = piToolsOf(
      createTaskTools({ update, startNow } as unknown as TaskToolsDelegate),
    ) as unknown as {
      name: string;
      execute: (
        id: string,
        params: Record<string, unknown>,
      ) => Promise<{ content: { text: string }[] }>;
    }[];
    const answer = await tools
      .find((tool) => tool.name === "update_task")
      ?.execute("launch", {
        task: "FORK-9",
        account: "one@example.com",
        runs_on: "ultra",
        start_now: true,
      });
    expect(startNow).not.toHaveBeenCalled();
    expect(answer?.content[0]?.text).toContain("Account one on ultra is paused.");
  });
});

describe("the task's record", () => {
  function setup() {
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
    return { db, repos, tasks };
  }

  it("keeps the asked account and computer across a restart, says so in its timeline, and clears on any", () => {
    const { db, repos, tasks } = setup();
    const task = seedTask(tasks, {
      id: "pinned",
      title: "Build it",
      repoId: "project",
      status: "queued",
      shape: { kind: "unclear" },
    });
    const changes = tasks.updateFields(
      task.id,
      {
        runsOn: { ask: "ultra", words: "ultra (This task)" },
        accountAsk: { ask: KEY, words: "only Account one <one@example.com> [id one]" },
      },
      "firstmate",
    );
    expect(changes.join("\n")).toContain("Runs on: ultra (This task)");
    expect(changes.join("\n")).toContain("Account: only Account one <one@example.com> [id one]");
    // Read by a new service over the same record, as after a restart.
    const again = new TaskService({ db, repos });
    expect(again.get(task.id)?.shape).toMatchObject({ runs_on_ask: "ultra", account_ask: KEY });
    again.updateFields(task.id, { accountAsk: { ask: null, words: "any account" } }, "firstmate");
    expect(again.get(task.id)?.shape?.account_ask).toBeUndefined();
    expect(again.get(task.id)?.shape?.runs_on_ask).toBe("ultra");
  });
});

describe("moves of a task asked onto an account", () => {
  const record = { id: "t1", key: "FORK-9", title: "Build it", shape: { account_ask: KEY } };

  it("an account switch, the host's own run-out move included, is refused and touches nothing", async () => {
    const releaseSession = vi.fn();
    const recordMove = vi.fn();
    const deps = {
      options: {
        tasks: {
          get: () => ({ ...record, status: "active" }),
          stays: { door: () => ({ kind: "pass" }) },
          placement: { recordMove },
        },
        accounts: { allowsTask: () => true },
        machines: { accountOf: () => KEY },
      },
      host: { machineOf: () => "ultra", releaseSession },
      moving: new Set<string>(),
    } as unknown as AccountSwitchDeps;
    const answer = await switchTaskAccount(deps, "t1", "two@ultra", {
      fromLabel: "Account one",
      queueIfBusy: true,
    });
    expect(answer.ok).toBe(false);
    expect(answer.said.m).toBe("crewmateSwitchAskedAccount");
    expect(releaseSession).not.toHaveBeenCalled();
    expect(recordMove).not.toHaveBeenCalled();
  });

  it("a move to another computer is refused, and so is a change of Runs on alone", () => {
    expect(computerMoveLeavesAccountAsk(record, 'FORK-9 "Build it"')).toContain(
      'FORK-9 "Build it" did not move: it is asked to run on one account',
    );
    expect(computerMoveLeavesAccountAsk({ shape: {} }, "x")).toBeUndefined();
    expect(runsOnLeavesAccountAsk(record, "mini")).toContain("where it runs cannot change alone");
    expect(runsOnLeavesAccountAsk({ ...record, shape: {} }, "mini")).toBeUndefined();
  });
});
