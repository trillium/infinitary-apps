import { join } from "node:path";
import type { ResourceObservation } from "@shared/resources";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import type { HostOps } from "../orchestrator/hostOps";
import { openDatabase } from "../storage/db";
import { seedTask } from "../tasks/seedTask";
import { taskRowChannels } from "../tasks/taskRowChannels";
import { TaskService } from "../tasks/taskService";
import { ComputerLoads, placedPriorities } from "./computerLoads";
import { LoadLine, workLoadLine } from "./loadLine";
import { processesFromPs } from "./processResources";

// The captain's words (FORK-1265, fast-path-press): "a captain's fast path on a task whose
// run waits behind normal runs puts it first on the home and in a work computer's order,
// and off puts it back".
const gib = 1024 ** 3;
// A recorded Mac reading: 14 cores at 9.5 idle give 7.6 processors.
const busy: ResourceObservation = {
  epoch: "4f0c2a8e-6b1d-4c3e-9a57-2d8f1e0b7c64",
  sequence: 1,
  status: "sampled",
  sampleMs: 2000,
  cpu: { logicalCpus: 14, idleFraction: 9.5 / 14 },
  memory: {
    totalBytes: 24 * gib,
    freeBytes: 16 * gib,
    availableBytes: 16 * gib,
    memoryPressure: "normal",
  },
};
// Recorded Mac rows: a crewmate's wrapper (parent 4210) leading each run's group.
const leader = (pid: number) =>
  processesFromPs(`  ${pid - 1}  4210  4210 0:00.02  2800 Tue Nov  3 21:25:10 2026
  ${pid}  ${pid - 1}  ${pid} 0:00.03  3100 Tue Nov  3 21:25:10 2026
`) ?? [];

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function homeTasks() {
  const db = openDatabase(scratchDir("fast-path-record-"));
  cleanups.push(() => db.close());
  const tasks = new TaskService({ db, strict: true });
  const seeded = (id: string, title: string, deviceId?: string) =>
    seedTask(tasks, {
      id,
      title,
      intent: { goal: `${title}.`, userWords: `${title}.` },
      status: "running",
      branch: id,
      ...(deviceId ? { deviceId } : {}),
    }).id;
  // The home's receiver, as the window's channel reaches it.
  const press = taskRowChannels(() => ({}) as HostOps, tasks)["inf:task:fast-path"];
  return { tasks, seeded, press };
}

describe("the captain's fast path on the heavy-run line", () => {
  it("puts a waiting run first on the home's line, a running run keeps going, and leaving puts it back", async () => {
    const { tasks, seeded, press } = homeTasks();
    const build = seeded("build-app", "Build the app");
    const suite = seeded("run-suite", "Run the suite");
    const contacts = seeded("contacts-build", "Build the contacts sync");
    const rows = [...leader(4302), ...leader(4403), ...leader(4503)];
    const line = new LoadLine({
      stateFile: join(scratchDir("fast-path-line-"), "holds.json"),
      now: () => 0,
      processes: async () => rows,
      groupExists: () => true,
      priority: (taskId) => tasks.get(taskId)?.priority,
    });
    cleanups.push(() => line.dispose());
    line.observe(busy, rows);
    const home = new ComputerLoads({
      local: line,
      overrides: () => [],
      moving: () => [],
      priority: (taskId) => tasks.get(taskId)?.priority,
      work: {
        ask: vi.fn(),
        inReach: () => false,
        takesCurrentWork: () => false,
        onWorkDevice: () => () => {},
      },
      now: () => 0,
    });
    cleanups.push(() => home.dispose());
    cleanups.push(home.follow(tasks));
    const claim = (taskId: string, pid: number, cpu: number) =>
      line.forTask(taskId).claim({ pid, demand: { cpu, memoryBytes: gib } });
    const order = () =>
      line.snapshot().runs.map((run) => [run.taskId, run.state, run.ahead, run.priority]);
    // The app's run takes 6 of 7.6 processors; the suite waits first for 6; the contacts
    // build, needing 6 as well, joins behind it.
    expect((await claim(build, 4302, 6)).state).toBe("running");
    await claim(suite, 4403, 6);
    await claim(contacts, 4503, 6);
    expect(order()).toEqual([
      [build, "running", 0, undefined],
      [suite, "waiting", 0, undefined],
      [contacts, "waiting", 1, undefined],
    ]);

    expect(press(contacts, true, { panel: "Tasks" })).toEqual({ ok: true, changed: true });
    // Well inside the line's own two-second pass: only the record's change can reorder it.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(order()).toEqual([
      [build, "running", 0, undefined],
      [suite, "waiting", 1, undefined],
      [contacts, "waiting", 0, 0],
    ]);

    expect(press(contacts, false)).toEqual({ ok: true, changed: true });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(order()).toEqual([
      [build, "running", 0, undefined],
      [suite, "waiting", 0, undefined],
      [contacts, "waiting", 1, undefined],
    ]);
  });

  it("sends a work computer an order that puts the task's waiting run first, and leaving sends it back", async () => {
    const { tasks, seeded, press } = homeTasks();
    const build = seeded("build-app", "Build the app", "mini");
    const suite = seeded("run-suite", "Run the suite", "mini");
    const contacts = seeded("contacts-build", "Build the contacts sync", "mini");
    const rows = [...leader(4302), ...leader(4403), ...leader(4503)];
    const started = workLoadLine({
      stateFile: join(scratchDir("fast-path-work-"), "holds.json"),
      now: () => 0,
      processes: async () => rows,
      groupExists: () => true,
    });
    cleanups.push(() => started.line.dispose());
    started.line.observe(busy, rows);
    const ask = vi.fn(async (_device: string, _channel: string, args: unknown) =>
      started.answer(args),
    );
    const home = new ComputerLoads({
      local: { snapshot: () => ({ runs: [] }), taskIds: () => [], reconsider: () => {} },
      overrides: () => [],
      moving: () => [],
      priority: (taskId) => tasks.get(taskId)?.priority,
      priorities: (computerId) => placedPriorities(tasks.listLive(), computerId),
      work: {
        ask,
        inReach: () => true,
        takesCurrentWork: () => true,
        onWorkDevice: () => () => {},
      },
      now: () => 0,
    });
    cleanups.push(() => home.dispose());
    cleanups.push(home.follow(tasks));
    await home.refresh("mini");
    const claim = (taskId: string, pid: number, cpu: number) =>
      started.line.forTask(taskId).claim({ pid, demand: { cpu, memoryBytes: gib } });
    const order = () =>
      started.line.snapshot().runs.map((run) => [run.taskId, run.state, run.ahead, run.priority]);
    expect((await claim(build, 4302, 6)).state).toBe("running");
    await claim(suite, 4403, 6);
    await claim(contacts, 4503, 6);
    const sent = ask.mock.calls.length;

    press(contacts, true);
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(sent + 1));
    expect(ask.mock.calls[sent]?.[2]).toEqual([
      { overrides: [], moving: [], priorities: { [contacts]: 0 } },
    ]);
    await vi.waitFor(() =>
      expect(order()).toEqual([
        [build, "running", 0, undefined],
        [suite, "waiting", 1, undefined],
        [contacts, "waiting", 0, 0],
      ]),
    );

    press(contacts, false);
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(sent + 2));
    expect(ask.mock.calls[sent + 1]?.[2]).toEqual([{ overrides: [], moving: [] }]);
    await vi.waitFor(() =>
      expect(order()).toEqual([
        [build, "running", 0, undefined],
        [suite, "waiting", 0, undefined],
        [contacts, "waiting", 1, undefined],
      ]),
    );
  });
});
