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
  makeBundle,
  marker,
  onMac,
  options,
  readResult,
  ready,
  sh,
  startV1,
  until,
  type World,
  world,
} from "./helpers/fork_appSwitchWorld.ts";

// Intent (FORK-956): crew runs on a busy Mac overlap without a gap, so a switch waiting for a moment
// with none was refused after an hour, twice. A switch with --wait-idle gets that moment inside its
// wait: the running runs end by themselves, the line starts none meanwhile, the waiting ones keep
// their place, and nobody quiets the crew. These cases run the real script against a real load line,
// its task channel and the real run wrappers, started from the stand-in v1's own folder.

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

const live = (w: World) => marker(join(w.apps, "Infinitary.app"));

describe.skipIf(!onMac)("scripts/app-switch.sh among crew runs", { concurrent: true }, () => {
  it("switches inside its wait while runs keep coming, ends none of them, and starts the waiting ones after", async (t) => {
    const c = await crew(t);
    const { runs, stop } = overlap(c);
    await until(() => c.states().filter((state) => state === "running").length >= 2);

    const s = switchTo(c, ["--wait-idle", "30"]);
    await until(() => existsSync(c.ask));
    const running = runs.filter((run) => c.state(run.task) === "running");
    expect(await s.ended, s.output()).toBe(0);

    expect(readResult(c.w.apps).state).toBe("switched");
    expect(live(c.w)).toBe("0.8.17-fork.2");
    expect(running.length).toBeGreaterThan(0);
    for (const run of running) expect(await run.ended, run.errors()).toBe(0);
    const waited = runs.filter((run) => run.errors().includes("switch to another build"));
    expect(waited.length).toBeGreaterThan(0);
    stop();
    for (const run of waited) expect(await run.ended, run.errors()).toBe(0);
  });

  it("is refused among the same runs with --hold-runs 0, which asks the line nothing", async (t) => {
    const c = await crew(t);
    overlap(c);
    await until(() => c.states().filter((state) => state === "running").length >= 2);
    const s = switchTo(c, ["--wait-idle", "8", "--hold-runs", "0"]);
    expect(await s.ended, s.output()).toBe(2);
    expect(readResult(c.w.apps).reason).toContain("load-run");
    expect(live(c.w)).toBe("0.8.16-fork.3");
    expect(existsSync(c.ask)).toBe(false);
  });

  // The running runs of the measured morning ended within 60 minutes 83% of the time and within 90
  // minutes 92%, so an ask that ends before a 90-minute wait does loses the switch that later gap.
  it("asks the line once for the whole of a 90-minute wait", async (t) => {
    const c = await crew(t);
    c.start("long", 60);
    await until(() => c.state("long") === "running");
    const started = Math.floor(Date.now() / 1000);
    switchTo(c, ["--wait-idle", "5400"]);
    await until(() => existsSync(c.ask));
    const { until: end } = JSON.parse(readFileSync(c.ask, "utf8")) as { until: number };
    expect(end - started).toBeGreaterThanOrEqual(5400);
    c.start("next", 1);
    await until(() => c.state("next") === "waiting");
  });

  it("goes once nothing runs, though a run has just asked and no line has named it yet", async (t) => {
    const c = await crew(t);
    // The script's own process list, which holds the first look that shows no load run until the test
    // has started one: a run whose command begins right after that look.
    const bin = join(c.w.root, "looks");
    const [looked, go] = [join(bin, "looked"), join(bin, "go")];
    mkdirSync(bin);
    writeFileSync(
      join(bin, "ps"),
      `#!/bin/bash
shown="$(/bin/ps "$@")"
printf '%s\\n' "$shown"
[[ "$*" == *pgid* && ! -e "${looked}" ]] || exit 0
! grep -F "${c.w.apps}/" <<<"$shown" | grep -qE "load-(supervisor|run)" || exit 0
touch "${looked}"
until [[ -e "${go}" ]]; do sleep 0.05; done
`,
      { mode: 0o755 },
    );
    const s = switchTo(c, ["--wait-idle", "30"], { PATH: `${bin}:${process.env.PATH}` });
    await until(() => existsSync(looked));
    // Paused before its first step, so it has asked no line when the switch goes on.
    const fresh = c.start("fresh", 1, "infinitary-load-run");
    process.kill(fresh.pid, "SIGSTOP");
    writeFileSync(go, "");
    expect(await s.ended, s.output()).toBe(0);
    expect(readResult(c.w.apps).state).toBe("switched");
    expect(live(c.w)).toBe("0.8.17-fork.2");
    process.kill(fresh.pid, "SIGCONT");
    expect(await fresh.ended, fresh.errors()).toBe(0);
  });

  it("holds back a run that asks an idle line once a switch has found nothing running", async (t) => {
    const c = await crew(t);
    // The read the crew's first reading began ends before the ask is there, so only the claim's own can find it.
    await c.line.forTask("next").hearSwitch?.();
    // The ask as the script writes it, from a process that lives on.
    writeFileSync(c.ask, `{"pid":${process.pid},"until":${Math.floor(Date.now() / 1000) + 600}}\n`);
    const next = c.start("next", 1);
    await until(() => next.errors().includes("switch to another build"));
    expect(c.state("next")).toBe("waiting");
    rmSync(c.ask);
    expect(await next.ended, next.errors()).toBe(0);
  });

  it("holds nothing back once it is killed outright, though its ask stays behind", async (t) => {
    const c = await crew(t);
    c.start("long", 60);
    await until(() => c.state("long") === "running");
    switchTo(c, ["--wait-idle", "40"]);
    await until(() => existsSync(c.ask));
    const next = c.start("next", 1);
    await until(() => c.state("next") === "waiting");
    process.kill(switchPid(c.w) ?? Number.NaN, "SIGKILL");
    expect(await next.ended, next.errors()).toBe(0);
    expect(existsSync(c.ask)).toBe(true);
  });

  it("still counts a waiting run as busy when the running build answers no ask, whatever an earlier answer names", async (t) => {
    const c = await crew(t);
    // Kept waiting by an ask of this test's own, which the switch below neither writes nor ends.
    writeFileSync(c.ask, `{"pid":${process.pid},"until":${Math.floor(Date.now() / 1000) + 600}}`);
    c.start("next", 1);
    await until(() => c.state("next") === "waiting");
    const pid = c.line.forTask("next").groups()[0]?.pid;
    // A build from before the ask reads none, so the switch's data folder has no line that answers.
    const older = join(c.w.root, "older-build");
    mkdirSync(join(older, "load"), { recursive: true });
    writeFileSync(join(older, "load/app-switch-answer"), `{"pid":1,"until":1798137585}\n${pid}\n`);
    const s = switchTo(c, ["--wait-idle", "3", "--data-dir", older]);
    expect(await s.ended, s.output()).toBe(2);
    expect(readResult(c.w.apps).reason).toContain(String(pid));
    expect(live(c.w)).toBe("0.8.16-fork.3");
  });

  // 2026-12-18 at a Pacific wall-clock time (UTC-8), as the epoch seconds the script's --now takes.
  const at = (hhmmss: string) => [
    "--now",
    String(Math.floor(Date.parse(`2026-12-18T${hhmmss}-08:00`) / 1000)),
  ];
  const setHold = (w: World) =>
    sh(w, ["hold", "set", "01:00", "06:30", "America/Los_Angeles", ...options(w)]);

  it("lets the runs go on once the daily hold begins, since no switch starts in it", async (t) => {
    const c = await crew(t);
    c.start("long", 60);
    await until(() => c.state("long") === "running");
    setHold(c.w);
    // Five minutes before the hold no switch starts any more, 15 seconds from here, while the wait has
    // minutes left and the long run still goes: only the hold can let the next run start.
    switchTo(c, ["--wait-hold", "--wait-idle", "300", ...at("00:54:45")]);
    await until(() => existsSync(c.ask));
    const next = c.start("next", 1);
    await until(() => c.state("next") === "waiting");
    expect(await next.ended, next.errors()).toBe(0);
    expect(c.state("long")).toBe("running");
    expect(existsSync(c.ask)).toBe(false);
  });

  it("asks the line only once the daily hold has ended", async (t) => {
    const c = await crew(t);
    c.start("long", 60);
    await until(() => c.state("long") === "running");
    setHold(c.w);
    const s = switchTo(c, ["--wait-hold", "--wait-idle", "50", ...at("06:29:45")]);
    await until(() => s.output().includes("waiting for the hold to end"));
    expect(existsSync(c.ask)).toBe(false);
    await until(() => existsSync(c.ask));
    await until(() => s.output().includes("the hold has ended"));
  });
});
