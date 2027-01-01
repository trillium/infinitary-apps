import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { ResourceObservation } from "@shared/resources";
import { beforeAll, describe, expect, it, type TestContext, vi } from "vitest";
import { AxiChannel } from "../src/core/axi/channel.ts";
import { hostEnv } from "../src/core/hostEnv.ts";
import { LoadLine } from "../src/core/placed/loadLine.ts";
import { forkChildProcess } from "../src/core/sql/forkChildProcess.ts";
import { bundleAxiProcess } from "./helpers/axiProcessBundle.ts";
import {
  addAnswers,
  appSwitchScript,
  appSwitchStandIns,
  factsFile,
  jobBundle,
  makeBundle,
  marker,
  onMac,
  options,
  readResult,
  ready,
  startV1,
  until,
  type World,
  world,
} from "./helpers/fork_appSwitchWorld.ts";

// Intent (FORK-956): crew runs on a busy Mac overlap without a gap, so a switch that waited for a
// moment with none was refused after an hour, twice; a switch neither starves among them nor needs
// a person to quiet the crew.
// Intent (the hot swap plan's part "Switch builds by folder, never by rename"): a load run that runs
// from the old build's folder no longer refuses or delays a switch. The switch therefore waits for no
// run and asks the line nothing; the line still holds runs back for an ask left beside its holds.
// These cases run the real script against a real load line, its task channel and the real run
// wrappers, started from the stand-in v1's own folder.

vi.setConfig({ testTimeout: 60_000 });
appSwitchStandIns();

// The ordinary-use Mac reading recorded by SCR-380 (loadLine.integration.test.ts), at rest.
const reading: ResourceObservation = {
  epoch: "4f0c2a8e-6b1d-4c3e-9a57-2d8f1e0b7c64",
  sequence: 1,
  status: "sampled",
  sampleMs: 250,
  cpu: { logicalCpus: 10, idleFraction: 0.9 },
  memory: {
    totalBytes: 25_165_824 * 1024,
    freeBytes: 356_672 * 1024,
    purgeableBytes: 335_184 * 1024,
    fileBackedBytes: 6_852_624 * 1024,
  },
};

let entry = "";
beforeAll(async () => {
  if (onMac) entry = await bundleAxiProcess();
}, 60_000);

type Crew = Awaited<ReturnType<typeof crew>>;

/** v1 running with a crew: its load line on the data folder's saved holds, and runs through its own wrapper. */
async function crew(t: TestContext) {
  // Ends newest first, so what a case started stops before the Mac it ran on.
  const ends: (() => void)[] = [];
  t.onTestFinished(() => {
    for (const end of ends.reverse()) end();
  });
  const w = world(undefined, (end) => ends.push(end));
  const v2 = join(w.side, "Infinitary-0.8.17-fork.2.app");
  makeBundle(v2, "0.8.17-fork.2");
  for (const bundle of [v2, join(w.apps, "Infinitary.app")]) {
    addAnswers(bundle);
    const resources = join(bundle, "Contents/Resources");
    cpSync(resolve("resources/axi-bin"), join(resources, "axi-bin"), { recursive: true });
    cpSync(resolve("vendor/load-bin"), join(resources, "load-bin"), { recursive: true });
  }
  startV1(w, { window: false });
  await ready(w, 2);
  const line = new LoadLine({ stateFile: join(w.data, "load/holds.json"), now: () => 0 });
  mkdirSync(join(w.data, "load"), { recursive: true });
  line.observe(reading, null);
  const channel = await AxiChannel.open({
    spawner: forkChildProcess(entry),
    binDir: resolve("resources/axi-bin"),
    version: "9.9.9-test",
    keysDir: join(w.root, "keys"),
  });
  const children: ChildProcess[] = [];
  ends.push(() => {
    for (const child of children) if (child.exitCode === null) child.kill("SIGTERM");
    channel.close();
    line.dispose();
  });
  /** One crew run of so many seconds, as a task's shell starts it from the running build. */
  const start = (task: string, seconds: number, command = "infinitary-load-axi") => {
    const shell = channel.grant(task, { load: line.forTask(task) });
    const child = spawn(
      join(w.apps, "Infinitary.app/Contents/Resources/axi-bin", command),
      ["run", "--processors", "0.5", "--memory-mib", "64", "--", "/bin/sleep", String(seconds)],
      { cwd: w.root, env: hostEnv({ ...shell.env }), stdio: ["ignore", "ignore", "pipe"] },
    );
    children.push(child);
    let errors = "";
    child.stderr?.on("data", (chunk) => {
      errors += String(chunk);
    });
    return {
      task,
      pid: child.pid ?? Number.NaN,
      errors: () => errors,
      ended: once(child, "exit").then(([code]) => code),
    };
  };
  const state = (task: string) => line.snapshot().runs.find((run) => run.taskId === task)?.state;
  const states = () => line.snapshot().runs.map((run) => run.state);
  const ask = join(w.data, "load/app-switch-ask.json");
  return { w, v2, line, start, state, states, ask, ends };
}

/** The process number of the switch's one-shot job, while it runs. */
function switchPid(w: World): number | undefined {
  const file = join(w.apps, ".switch/lock/pid");
  const pid = existsSync(file) ? Number(readFileSync(file, "utf8")) : undefined;
  return pid && spawnSync("ps", ["-p", String(pid)]).status === 0 ? pid : undefined;
}

/** The switch, beside this process's own line, which a synchronous run would stop. */
function switchTo(c: Crew, extra: string[], env: NodeJS.ProcessEnv = {}) {
  const child = spawn(
    "bash",
    [
      appSwitchScript,
      "switch",
      c.v2,
      ...options(c.w, ["--facts", factsFile("same", "no change")]),
      "--probe",
      `test -e "$APP_SWITCH_LIVE/Contents/Resources/answers"`,
      ...extra,
    ],
    { env: { ...process.env, HOME: c.w.home, ...env }, stdio: ["ignore", "pipe", "pipe"] },
  );
  let output = "";
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (chunk) => {
      output += String(chunk);
    });
  c.ends.push(() => {
    child.kill("SIGKILL");
    const pid = switchPid(c.w);
    if (pid === undefined) return;
    // Paused first, so it starts nothing new between the end of its sleep and its own.
    process.kill(pid, "SIGSTOP");
    spawnSync("pkill", ["-KILL", "-P", String(pid)]);
    process.kill(pid, "SIGKILL");
  });
  return { output: () => output, ended: once(child, "exit").then(([code]) => code) };
}

/** Starts a three-second run each second, so runs always overlap, until stopped. */
function overlap(c: Crew) {
  const runs = [c.start("run-0", 3)];
  const timer = setInterval(() => runs.push(c.start(`run-${runs.length}`, 3)), 1_000);
  const stop = () => clearInterval(timer);
  c.ends.push(stop);
  return { runs, stop };
}

/** The version of the build launchd starts the run job from. */
const live = (w: World) => marker(jobBundle(w));

describe.skipIf(!onMac)("scripts/app-switch.sh among crew runs", { concurrent: true }, () => {
  it("switches at once while runs keep coming, ends none of them and asks the line nothing", async (t) => {
    const c = await crew(t);
    const { runs, stop } = overlap(c);
    await until(() => c.states().filter((state) => state === "running").length >= 2);
    const running = runs.filter((run) => c.state(run.task) === "running");

    const s = switchTo(c, []);
    expect(await s.ended, s.output()).toBe(0);
    stop();

    expect(readResult(c.w.apps).state).toBe("switched");
    expect(live(c.w)).toBe("0.8.17-fork.2");
    expect(existsSync(c.ask)).toBe(false);
    expect(running.length).toBeGreaterThan(0);
    for (const run of runs) {
      expect(await run.ended, run.errors()).toBe(0);
      expect(run.errors()).not.toContain("switch to another build");
    }
  });

  it("accepts --wait-idle and --hold-runs 0 from an older command line, waits for no run and asks the line nothing", async (t) => {
    const c = await crew(t);
    c.start("long", 60);
    await until(() => c.state("long") === "running");
    const s = switchTo(c, ["--wait-idle", "300", "--hold-runs", "0"]);
    expect(await s.ended, s.output()).toBe(0);
    expect(readResult(c.w.apps).state).toBe("switched");
    expect(live(c.w)).toBe("0.8.17-fork.2");
    expect(c.state("long")).toBe("running");
    expect(existsSync(c.ask)).toBe(false);
  });

  it("the line holds back a run that asks while an ask stands, and starts it once the ask is gone", async (t) => {
    const c = await crew(t);
    // The read the crew's first reading began ends before the ask is there, so only the claim's own can find it.
    await c.line.forTask("next").hearSwitch?.();
    // An ask from a process that lives on.
    writeFileSync(c.ask, `{"pid":${process.pid},"until":${Math.floor(Date.now() / 1000) + 600}}\n`);
    const next = c.start("next", 1);
    await until(() => next.errors().includes("switch to another build"));
    expect(c.state("next")).toBe("waiting");
    rmSync(c.ask);
    expect(await next.ended, next.errors()).toBe(0);
  });

  it("the line holds nothing back once the asking process is killed outright, though its ask stays behind", async (t) => {
    const c = await crew(t);
    const asker = spawn("/bin/sleep", ["600"], { stdio: "ignore" });
    c.ends.push(() => asker.kill("SIGKILL"));
    await c.line.forTask("next").hearSwitch?.();
    writeFileSync(c.ask, `{"pid":${asker.pid},"until":${Math.floor(Date.now() / 1000) + 600}}\n`);
    const next = c.start("next", 1);
    await until(() => c.state("next") === "waiting");
    asker.kill("SIGKILL");
    expect(await next.ended, next.errors()).toBe(0);
    expect(existsSync(c.ask)).toBe(true);
  });
});
