import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ResourceObservation } from "@shared/resources";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { SWITCH_ANSWER_FILE, SWITCH_ASK_FILE, SwitchHold } from "./fork_switchHold";
import { type LoadClaim, LoadLine } from "./loadLine";
import { type ProcessReading, processesFromPs } from "./processResources";

// Intent (FORK-956): two app switches waited an hour and an hour and a half for a moment with no
// heavy run, because crew runs overlapped without a gap. While scripts/app-switch.sh asks, the line
// starts no new run and names the ones that only wait; it never stops a running one, and an ask whose
// switch is gone holds nothing (docs/heavy-runs.md, "An app switch").

// The recorded wrapper rows uncollectedAdmissions.test.ts uses: each run's wrapper leads its group.
const recorded =
  processesFromPs(`  4301  4210  4210 0:00.02  2800 Tue Nov  3 21:20:01 2026
  4302  4301  4302 0:00.04  3120 Tue Nov  3 21:20:01 2026
  4402  4210  4210 0:00.02  2800 Tue Nov  3 21:25:10 2026
  4403  4402  4403 0:00.03  3100 Tue Nov  3 21:25:10 2026
`) ?? [];
const GIB = 1024 ** 3;
// A 14-core, 24 GB Mac at rest: room for both runs, so only the switch can hold one.
const rest: Extract<ResourceObservation, { status: "sampled" }> = {
  epoch: "4f0c2a8e-6b1d-4c3e-9a57-2d8f1e0b7c64",
  sequence: 1,
  status: "sampled",
  sampleMs: 2000,
  cpu: { logicalCpus: 14, idleFraction: 0.9 },
  memory: {
    totalBytes: 24 * GIB,
    freeBytes: 16 * GIB,
    availableBytes: 16 * GIB,
    memoryPressure: "normal",
  },
};
const demand = { cpu: 2, memoryBytes: GIB };
const first = { pid: 4302, demand };
const second = { pid: 4403, demand };
const WALL = Date.parse("2026-12-21T07:51:00-08:00");

const lines: LoadLine[] = [];
afterEach(() => {
  for (const line of lines.splice(0)) line.dispose();
});

function setup(overridden: ReadonlySet<string> = new Set(), scheduler = true) {
  const folder = scratchDir("switch-line-");
  const rows: ProcessReading[] = recorded.map((row) => ({ ...row }));
  const line = new LoadLine({
    stateFile: join(folder, "holds.json"),
    now: () => 0,
    wallClock: () => WALL,
    processes: async () => rows,
    groupExists: () => true,
    overridden: (taskId) => overridden.has(taskId),
    scheduler: () => scheduler,
  });
  lines.push(line);
  line.observe(rest, null);
  const states = () => line.snapshot().runs.map((run) => [run.taskId, run.state]);
  const ask = (text: string) => writeFileSync(join(folder, SWITCH_ASK_FILE), `${text}\n`);
  return {
    line,
    /** A wrapper's claim as the task channel passes it on. */
    claim: async (task: string, input: LoadClaim) => {
      const load = line.forTask(task);
      await load.hearSwitch?.();
      return load.claim(input);
    },
    ask,
    /** The ask scripts/app-switch.sh writes, from this live process for the next hour. */
    askNow: () => {
      const text = `{"pid":${process.pid},"until":${WALL / 1000 + 3600}}`;
      ask(text);
      return text;
    },
    letGo: () => rmSync(join(folder, SWITCH_ASK_FILE)),
    answered: (text: string) =>
      vi.waitFor(() => {
        const file = join(folder, SWITCH_ANSWER_FILE);
        expect(existsSync(file) ? readFileSync(file, "utf8") : undefined).toBe(text);
      }),
    states,
    /** What the line holds once the read its last pass began has ended. */
    settled: (expected: string[][]) => vi.waitFor(() => expect(states()).toEqual(expected)),
  };
}

describe("the heavy-run line while an app switch waits", () => {
  it("starts no new run beside the running one, names the waiting one, and starts it once the switch lets go", async () => {
    const f = setup();
    await f.claim("A", first);
    const ask = f.askNow();
    const held = await f.claim("B", second);

    expect(held).toMatchObject({ state: "waiting", switching: true });
    expect(f.states()).toEqual([
      ["A", "running"],
      ["B", "waiting"],
    ]);
    await f.answered(`${ask}\n4403\n`);

    f.letGo();
    f.line.observe({ ...rest, sequence: 2 }, null);
    await f.settled([
      ["A", "running"],
      ["B", "running"],
    ]);
  });

  it("holds back even a lone first run, which otherwise needs no room", async () => {
    const f = setup();
    f.askNow();
    await f.claim("A", first);
    expect(f.states()).toEqual([["A", "waiting"]]);
  });

  it("holds a run back with the scheduler off, and starts it once the switch lets go", async () => {
    const f = setup(new Set(), false);
    const ask = f.askNow();
    await f.claim("A", first);
    expect(f.states()).toEqual([["A", "waiting"]]);
    await f.answered(`${ask}\n4302\n`);

    f.letGo();
    f.line.reconsider();
    await f.settled([["A", "running"]]);
  });

  it("starts a run the captain's recorded override passes, and never names it as waiting", async () => {
    const f = setup(new Set(["B"]));
    const ask = f.askNow();
    await f.claim("A", first);
    await f.claim("B", second);
    expect(f.states()).toEqual([
      ["A", "waiting"],
      ["B", "running"],
    ]);
    await f.answered(`${ask}\n4302\n`);
  });

  // No switch waits for a container, and a task's conversation opens only once its container has room.
  it.each([
    ["on", true],
    ["off", false],
  ] as const)(
    "starts a task's container beside the run it holds back, with the scheduler %s",
    async (_, scheduler) => {
      const f = setup(new Set(), scheduler);
      f.askNow();
      await f.claim("A", first);
      await f.claim("B", { ...second, container: true });
      expect(f.states()).toEqual([
        ["A", "waiting"],
        ["B", "running"],
      ]);
    },
  );

  it("holds on when a read that began before the ask ends after one that found it", async () => {
    const ends: ((text: string) => void)[] = [];
    const hold = new SwitchHold(
      scratchDir("switch-read-"),
      () => WALL,
      () => {},
      () => new Promise((end) => ends.push(end)),
    );
    const early = hold.read();
    const late = hold.read();
    ends[1]?.(`{"pid":${process.pid},"until":${WALL / 1000 + 3600}}\n`);
    await late;
    expect(hold.on()).toBe(true);
    ends[0]?.("");
    await early;
    expect(hold.on()).toBe(true);
  });

  // A switch killed outright cleans up nothing, so its file alone must never hold the crew.
  // No system numbers a process this high, so it reads as one that has ended.
  const ended = 2 ** 31 - 1;
  it.each([
    ["whose switch has ended", `{"pid":${ended},"until":${WALL / 1000 + 3600}}`],
    ["whose time has passed", `{"pid":${process.pid},"until":${WALL / 1000}}`],
    ["that is no ask", "from=01:00"],
  ])("starts runs under an ask %s", async (_, text) => {
    const f = setup();
    f.ask(text);
    const run = await f.claim("A", first);
    expect(run.state).toBe("running");
  });
});
