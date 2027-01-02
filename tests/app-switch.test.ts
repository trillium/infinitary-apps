import { spawn } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { BackgroundContext } from "../src/core/helper/background.ts";
import { retireStrays, writeInstalled } from "../src/core/helper/background.ts";
import {
  addAnswers,
  alive,
  appSwitchScript,
  appSwitchStandIns,
  askedOf,
  bundlesIn,
  factsFile,
  jobBundle,
  jobFile,
  killFrom,
  launchctl,
  makeBundle,
  marker,
  onMac,
  options,
  plistData,
  plistFor,
  programIdentity,
  programOf,
  psFrom,
  RUN,
  readResult,
  ready,
  recordRun,
  rmAnswers,
  rmFile,
  run,
  sh,
  startCrashReporter,
  startGits,
  startLoadRun,
  startSupervisor,
  startV1,
  stub,
  tools,
  treeDigest,
  until,
  WORK,
  type World,
  world,
} from "./helpers/fork_appSwitchWorld.ts";
import { dataRehearsalCases } from "./helpers/fork_dataRehearsalCases.ts";

// Intent (FORK-168, direction d:fork-always-sign-and-install revision 4): scripts/app-switch.sh
// installs v2 whole beside the running v1 (in a side folder, because the app's own start-up
// deletes every other .app beside Infinitary.app), verifies it, switches by quitting the window and
// stopping both agents and starting v2 outside the app's own process tree, reverses itself when v2
// does not answer, and deletes nothing.
// Intent (the hot swap plan's part "Switch builds by folder, never by rename"): the switch points
// the run and work jobs at v2's own folder and renames no bundle, so a load run goes on in v1's
// folder through it, a helper started afterwards comes from its own build's folder, and a rollback
// returns by folder.
// These cases run it on stand-in bundles (a tiny compiled program as the app's executables), a
// stand-in launchctl and open, and a scratch HOME: never the real agents, bundles or data folder.
// The hold and the kept fixes are rehearsed in tests/fork_app-switch-hold.test.ts.

vi.setConfig({ testTimeout: 60_000 });

appSwitchStandIns();
// The data rehearsal's cases run in this file, on the stand-ins made above (tests/helpers/fork_dataRehearsalCases.ts).
dataRehearsalCases();

describe.skipIf(!onMac)("scripts/app-switch.sh install and verify", () => {
  it("installs v2 whole beside v1 under its own name and never writes into Infinitary.app", () => {
    const w = world();
    const src = join(w.root, "dist/Infinitary.app");
    makeBundle(src, "0.8.17+20261218.1430");
    const before = treeDigest(join(w.apps, "Infinitary.app"));

    const r = sh(w, ["install", src, ...options(w, ["--facts", factsFile("same", "no change")])]);

    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(bundlesIn(w.apps)).toEqual(["Infinitary.app"]);
    expect(bundlesIn(w.side)).toEqual(["Infinitary-0.8.17+20261218.1430.app"]);
    expect(treeDigest(join(w.apps, "Infinitary.app"))).toBe(before);
    expect(marker(join(w.side, "Infinitary-0.8.17+20261218.1430.app"))).toBe(
      "0.8.17+20261218.1430",
    );
    expect(r.stdout).toContain("saved data: no change");
    // The hidden staging copy became the bundle by one rename: no .incoming folder remains.
    expect(readdirSync(w.side).filter((n) => n.includes("incoming"))).toEqual([]);
  });

  it("gives a second build of the same version its own name instead of overwriting", () => {
    const w = world();
    const src = join(w.root, "dist/Infinitary.app");
    makeBundle(src, "0.8.17+20261218.1430");
    const args = ["install", src, ...options(w, ["--facts", factsFile("same", "no change")])];
    expect(sh(w, args).status).toBe(0);
    expect(sh(w, args).status).toBe(0);
    expect(bundlesIn(w.side)).toEqual([
      "Infinitary-0.8.17+20261218.1430-2.app",
      "Infinitary-0.8.17+20261218.1430.app",
    ]);
  });

  it("refuses the partial copy FORK-168 left (no Frameworks folder) and writes nothing beside v1", () => {
    const w = world();
    const src = join(w.root, "dist/Infinitary.app");
    makeBundle(src, "0.8.17-fork.2", { frameworks: false, helpers: 0 });

    const r = sh(w, ["install", src, ...options(w)]);

    expect(r.status).toBe(1);
    expect(r.stderr).toContain("Electron Framework is missing or incomplete");
    expect(r.stderr).toContain("no helper apps");
    expect(bundlesIn(w.apps)).toEqual(["Infinitary.app"]);
    expect(bundlesIn(w.side)).toEqual([]);
  });

  it("keeps installed bundles through the app's own start-up clean-up of its app folder", async () => {
    const w = world();
    const src = join(w.root, "dist/Infinitary.app");
    makeBundle(src, "0.8.17-fork.2");
    const r = sh(w, ["install", src, ...options(w, ["--facts", factsFile("same", "no change")])]);
    expect(r.status, r.stderr).toBe(0);
    const stray = join(w.apps, "Infinitary-0.8.99.app");
    makeBundle(stray, "0.8.99");
    const dataDir = join(w.root, "work");
    writeInstalled(dataDir, { service: null, app: join(w.apps, "Infinitary.app") });

    // Run from the app's own run agent on every start: it deletes every .app beside the recorded copy.
    await retireStrays({ dataDir } as BackgroundContext);

    expect(existsSync(stray), "control: a bundle left beside the app is deleted").toBe(false);
    expect(bundlesIn(w.apps)).toEqual(["Infinitary.app"]);
    expect(bundlesIn(w.side)).toEqual(["Infinitary-0.8.17-fork.2.app"]);
    expect(marker(join(w.side, "Infinitary-0.8.17-fork.2.app"))).toBe("0.8.17-fork.2");
  });

  // Intent (the part's second point): the app's own clean-up leaves a build's folder alone while a
  // process runs from it, a program whose path begins there or a script started with a shell.
  it("the app's own clean-up leaves a bundle beside the app alone while a process runs from it, and takes it once it ended", async () => {
    const w = world();
    const dataDir = join(w.root, "work");
    writeInstalled(dataDir, { service: null, app: join(w.apps, "Infinitary.app") });
    const byProgram = join(w.apps, "Infinitary-0.8.98.app");
    const byScript = join(w.apps, "Infinitary-0.8.99.app");
    makeBundle(byProgram, "0.8.98");
    makeBundle(byScript, "0.8.99");
    const program = spawn(programOf(byProgram), ["run"], { detached: true, stdio: "ignore" });
    program.unref();
    const bridge = join(byScript, "Contents/Resources/axi-bin/infinitary-axi");
    mkdirSync(dirname(bridge), { recursive: true });
    writeFileSync(bridge, "#!/bin/sh\nsleep 60\n");
    const script = spawn("/bin/sh", [bridge, "mcp"], { detached: true, stdio: "ignore" });
    script.unref();
    await until(() => psFrom(byProgram).length === 1 && psFrom(byScript).length === 1);

    await retireStrays({ dataDir } as BackgroundContext);

    expect(marker(byProgram)).toBe("0.8.98");
    expect(marker(byScript)).toBe("0.8.99");

    process.kill(program.pid ?? 0, "SIGKILL");
    process.kill(script.pid ?? 0, "SIGKILL");
    await until(() => psFrom(byProgram).length === 0 && psFrom(byScript).length === 0);
    await retireStrays({ dataDir } as BackgroundContext);

    expect(bundlesIn(w.apps)).toEqual(["Infinitary.app"]);
  });

  it("refuses to install the running bundle onto itself", () => {
    const w = world();
    const r = sh(w, ["install", join(w.apps, "Infinitary.app"), ...options(w)]);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("ever copied onto it");
  });

  it.each([
    ["a helper of another version", { helperBuild: "0.8.99" }, "helper Infinitary Helper"],
    ["a codesign refusal", "FAIL_CODESIGN", "codesign --verify --deep --strict refused"],
    [
      "a missing local code identity",
      "FAIL_IDENTITY",
      "does not carry this Mac's local code identity",
    ],
  ] as const)("verify fails on %s", (_name, fault, finding) => {
    const w = world();
    const b = join(w.side, "Infinitary-0.8.17.app");
    makeBundle(b, "0.8.17", typeof fault === "string" ? {} : fault);
    if (typeof fault === "string") writeFileSync(join(b, "Contents", fault), "");
    const r = sh(w, ["verify", b, ...options(w)]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(finding);
  });

  it("verify passes a complete bundle and prints every helper with its version", () => {
    const w = world();
    const b = join(w.side, "Infinitary-0.8.17.app");
    makeBundle(b, "0.8.17");
    const r = sh(w, ["verify", b, ...options(w)]);
    expect(r.status, r.stderr).toBe(0);
    for (const helper of [
      "Infinitary Helper.app",
      "Infinitary Helper (GPU).app",
      "Infinitary Helper (Plugin).app",
      "Infinitary Helper (Renderer).app",
    ])
      expect(r.stdout).toContain(`helper ${helper} 0.8.17`);
    expect(r.stdout).toContain("Electron Framework 43.8.13");
  });

  // Intent (FORK-656): on macOS 15 plutil writes a missing key's error to standard output, and the
  // script took that text for the helper's version. The stand-in gives any macOS that behavior.
  it("verify falls back to a helper's build when plutil prints a missing key's error as output", () => {
    const w = world();
    const b = join(w.side, "Infinitary-0.8.17.app");
    makeBundle(b, "0.8.17");
    const bin = join(w.root, "plutil-bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "plutil"), '#!/bin/bash\nexec /usr/bin/plutil "$@" 2>&1\n');
    chmodSync(join(bin, "plutil"), 0o755);

    const r = sh(w, ["verify", b, ...options(w)], { PATH: `${bin}:${process.env.PATH}` });

    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("helper Infinitary Helper.app 0.8.17\n");
  });
});

describe.skipIf(!onMac)("scripts/app-switch.sh switch", () => {
  function setup(window = true) {
    const w = world();
    const v2 = join(w.side, "Infinitary-0.8.17-fork.2.app");
    makeBundle(v2, "0.8.17-fork.2");
    addAnswers(v2);
    addAnswers(join(w.apps, "Infinitary.app"));
    startV1(w, { window });
    return { w, v2 };
  }
  const probe = ["--probe", `test -e "$APP_SWITCH_LIVE/Contents/Resources/answers"`];
  const facts = (verdict = "same", sentence = "no change") => [
    "--facts",
    factsFile(verdict, sentence),
  ];
  const starts = (bundle: string) =>
    readFileSync(join(bundle, "Contents/MacOS/Infinitary.log"), "utf8").split("\n").filter(Boolean);

  it("stops the window and both agents, points both jobs at v2's own folder and starts v2's agents and window there", async () => {
    const { w, v2 } = setup();
    const v1 = join(w.apps, "Infinitary.app");
    await ready(w, 3);
    const before = psFrom(v1).map((l) => l.split(/\s+/)[0] ?? "");
    expect(before).toHaveLength(3);
    const v1Program = programIdentity(programOf(v1));

    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]);

    expect(r.status, r.stderr + r.stdout).toBe(0);
    // No bundle moved or changed its name: each build is in the folder it was installed in.
    expect(marker(v1)).toBe("0.8.16-fork.3");
    expect(marker(v2)).toBe("0.8.17-fork.2");
    expect(bundlesIn(w.apps)).toEqual([".switch", "Infinitary.app"]);
    expect(bundlesIn(w.side)).toEqual(["Infinitary-0.8.17-fork.2.app"]);
    // Everything v1 ran is gone; v2 runs both agents and the window from its own folder.
    // A window this test started itself stays a zombie until node reaps it; that is an ended process.
    for (const pid of before) expect(alive(Number(pid)), `${pid} still runs`).toBe(false);
    expect(jobBundle(w, RUN)).toBe(v2);
    expect(jobBundle(w, WORK)).toBe(v2);
    // The switch's own link names the live build's folder, for a reader with no launchd to ask.
    expect(realpathSync(join(w.apps, ".switch/live"))).toBe(v2);
    const log = starts(v2);
    expect(log.filter((l) => l.endsWith("args=run ")).length).toBe(1);
    expect(log.filter((l) => l.endsWith("args=work run ")).length).toBe(1);
    expect(log.filter((l) => l.endsWith("args=")).length).toBe(1);
    expect(readResult(w.apps)).toMatchObject({
      state: "switched",
      windowWasOpen: true,
      from: v1,
      to: v2,
      replacedBundle: v1,
      liveBundle: v2,
    });
    expect(readResult(w.apps).savedData).toBe("no change");
    // The replaced build's own log shows it only ever started once, before the switch.
    expect(starts(v1)).toHaveLength(3);
    // A run still going in v1's folder ends itself when its program's file is another
    // (followInstalledProgram): the switch left that file as it was.
    expect(programIdentity(programOf(v1))).toBe(v1Program);
  });

  // Intent (the part's first point; FORK-1609's finding): the job's file keeps every key but its
  // program, and the job is let go and loaded anew, so launchd holds no requirement made from the
  // build an earlier load found there.
  it("writes only the program into each job's file, keeping its environment keys, and loads the job anew", async () => {
    const { w, v2 } = setup(false);
    await ready(w, 2);

    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]);

    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(plistData(join(w.root, `${RUN}.plist`))).toEqual({
      Label: RUN,
      RunAtLoad: true,
      ProgramArguments: [programOf(v2), "run"],
      EnvironmentVariables: { INFINITARY_RUN_AGENT: RUN, STUB_ENV: `kept for ${RUN}` },
      KeepAlive: { SuccessfulExit: false },
    });
    expect(plistData(join(w.root, `${WORK}.plist`))).toEqual({
      Label: WORK,
      RunAtLoad: true,
      ProgramArguments: [programOf(v2), "work", "run"],
      EnvironmentVariables: { INFINITARY_RUN_AGENT: WORK, STUB_ENV: `kept for ${WORK}` },
      KeepAlive: { SuccessfulExit: false },
    });
    // v2's two programs were started with the keys their files kept.
    expect(
      readFileSync(`${programOf(v2)}.env`, "utf8")
        .split("\n")
        .filter(Boolean)
        .sort(),
    ).toEqual([`kept for ${RUN}`, `kept for ${WORK}`]);
    // Each job was let go and then loaded again, and the load found v2's program in its file.
    // The first two calls loaded v1; the switch's own one-shot job is under another label.
    const ofJobs = askedOf(w).filter((call) => [RUN, WORK].includes(call.split(" ")[1] ?? ""));
    expect(ofJobs.slice(2)).toEqual([
      `bootout ${RUN}`,
      `bootout ${WORK}`,
      `bootstrap ${RUN} ${programOf(v2)}`,
      `bootstrap ${WORK} ${programOf(v2)}`,
    ]);
  });

  it("points a job's file that is not loaded too, so the next login does not start the build it left", async () => {
    const w = world();
    const v1 = join(w.apps, "Infinitary.app");
    const v2 = join(w.side, "Infinitary-0.8.17-fork.2.app");
    makeBundle(v2, "0.8.17-fork.2");
    addAnswers(v2);
    // Only the run job is loaded; the work job's file waits in LaunchAgents for the next login, and
    // the run job's own file in the data folder is the one a window loads when Start at login is off.
    expect(run(launchctl(w), ["bootstrap", "gui/501", plistFor(w, RUN, ["run"])]).status).toBe(0);
    const atLogin = jobFile(join(w.home, `Library/LaunchAgents/${WORK}.plist`), WORK, v1, [
      "work",
      "run",
    ]);
    const inData = jobFile(join(w.data, "run-agent.plist"), RUN, v1, ["run"]);
    // A file that starts another program is not this script's to write.
    const other = join(w.home, `Library/LaunchAgents/${RUN}.plist`);
    jobFile(other, RUN, join(w.root, "elsewhere/Other.app"), ["run"]);
    const otherBefore = readFileSync(other, "utf8");
    await ready(w, 1);

    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]);

    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(plistData(atLogin).ProgramArguments).toEqual([programOf(v2), "work", "run"]);
    expect(plistData(inData).ProgramArguments).toEqual([programOf(v2), "run"]);
    expect(readFileSync(other, "utf8")).toBe(otherBefore);
    // A job the switch did not find loaded is not started.
    expect(starts(v2).filter((l) => l.endsWith("args=work run "))).toEqual([]);
  });

  // Intent (the part's fifth point; FORK-168): Electron starts a helper by the path of the bundle
  // its own program runs from, so a program must find its own build at that path for as long as it
  // runs. With each build in a folder of its own, that holds on both sides of a switch.
  it("a helper started after the switch comes from the folder its own build runs from, on both sides", async () => {
    const { w, v2 } = setup(false);
    const v1 = join(w.apps, "Infinitary.app");
    await ready(w, 2);
    const stayed = startSupervisor(w);

    expect(sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]).status).toBe(0);

    const helpersOf = (bundle: string) =>
      psFrom(bundle).filter((l) => l.includes("Frameworks/Infinitary Helper.app/"));
    // v2's run starts a helper: it comes from v2's own folder, the one the job names.
    const run2 = Number(readFileSync(join(w.root, `bin/state/${RUN}.pid`), "utf8"));
    process.kill(run2, "SIGUSR1");
    await until(() => helpersOf(v2).length === 1);
    expect(helpersOf(v2)[0]).toContain(
      ` ${v2}/Contents/Frameworks/Infinitary Helper.app/Contents/MacOS/Infinitary Helper`,
    );
    // A program still going in v1's folder starts one too: v1's own, since v1 is still there.
    process.kill(stayed, "SIGUSR1");
    await until(() => helpersOf(v1).length === 1);
    expect(helpersOf(v1)[0]).toContain(
      ` ${v1}/Contents/Frameworks/Infinitary Helper.app/Contents/MacOS/Infinitary Helper`,
    );
    expect(marker(v1)).toBe("0.8.16-fork.3");
  });

  it("does not reopen a window that was not open", async () => {
    const { w, v2 } = setup(false);
    await ready(w, 2);
    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]);
    expect(r.status, r.stderr).toBe(0);
    expect(starts(v2).filter((l) => l.endsWith("args=")).length).toBe(0);
    expect(readResult(w.apps).windowWasOpen).toBe(false);
  });

  // Intent (FORK-406): a window left open from another build's folder would start the run itself,
  // from its own folder, once it saw the run stop; the switch quits every build's window first.
  it("quits a window opened from another build's folder before it stops the agents", async () => {
    const { w, v2 } = setup(false);
    const older = join(w.side, "Infinitary-0.8.15-fork.1.app");
    makeBundle(older, "0.8.15-fork.1");
    await ready(w, 2);
    const window = spawn(programOf(older), [], { detached: true, stdio: "ignore" });
    window.unref();
    await until(() => psFrom(older).length === 1);

    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]);

    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(alive(window.pid ?? 0)).toBe(false);
    const log = readFileSync(String(readResult(w.apps).log), "utf8");
    expect(log.indexOf("app-switch: window quit")).toBeGreaterThan(-1);
    expect(log.indexOf("app-switch: window quit")).toBeLessThan(
      log.indexOf("app-switch: stopped agent"),
    );
    // The window comes back as the live build's.
    expect(readResult(w.apps).windowWasOpen).toBe(true);
    expect(starts(v2).filter((l) => l.endsWith("args=")).length).toBe(1);
  });

  it("refuses inside the running app's process tree and changes nothing", async () => {
    const { w, v2 } = setup(false);
    const v1 = join(w.apps, "Infinitary.app");
    await ready(w, 2);
    const out = join(w.root, "tree.out");
    const args = [appSwitchScript, "switch", v2, ...options(w, [...probe, ...facts()])]
      .map((a) => `'${a}'`)
      .join(" ");
    // A shell started by the app's own run agent: its ancestor is the bundle's executable.
    const agent = spawn(join(v1, "Contents/MacOS/Infinitary"), ["run"], {
      detached: true,
      stdio: "ignore",
      env: {
        ...process.env,
        HOME: w.home,
        STUB_CHILD: `bash ${args} >'${out}' 2>&1; echo $? >'${out}.status'`,
      },
    });
    agent.unref();
    await until(() => existsSync(`${out}.status`));
    expect(readFileSync(`${out}.status`, "utf8").trim()).toBe("2");
    expect(readFileSync(out, "utf8")).toContain("inside the app's own process tree");
    expect(readFileSync(out, "utf8")).toContain("--detach");
    expect(jobBundle(w)).toBe(v1);
    expect(bundlesIn(w.apps)).toEqual(["Infinitary.app"]);
    expect(bundlesIn(w.side)).toEqual(["Infinitary-0.8.17-fork.2.app"]);
  });

  it("--detach runs the switch as its own launchd job, writing a log and a result file", async () => {
    const { w, v2 } = setup();
    await ready(w, 3);

    const r = sh(w, ["switch", v2, "--detach", ...options(w, [...probe, ...facts()])]);

    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout).toContain("runs as launchd job com.getinfinitary.infinitary.app-switch.");
    await until(() => existsSync(join(w.apps, ".switch/last/result.json")));
    const result = readResult(w.apps);
    expect(result.state).toBe("switched");
    expect(readFileSync(String(result.log), "utf8")).toContain(
      "app-switch: the app's own programs have left Infinitary.app",
    );
    expect(jobBundle(w)).toBe(v2);
    // The job unloads itself once the result is written.
    const label = /launchd job (\S+)/.exec(r.stdout)?.[1] ?? "";
    await until(() => run(launchctl(w), ["print", `gui/501/${label}`]).status === 113);
    const status = sh(w, ["status", ...options(w)]);
    expect(status.stdout).toContain('"state": "switched"');
  });

  it("refuses v2 when verification fails, and changes nothing", async () => {
    const { w, v2 } = setup();
    writeFileSync(join(v2, "Contents/FAIL_CODESIGN"), "");
    await ready(w, 3);
    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("did not verify; nothing was changed");
    expect(psFrom(join(w.apps, "Infinitary.app"))).toHaveLength(3);
    expect(jobBundle(w)).toBe(join(w.apps, "Infinitary.app"));
  });

  function seedData(w: World) {
    writeFileSync(join(w.data, "firstmate.db"), "main database");
    writeFileSync(join(w.data, "firstmate.db-wal"), "write-ahead log");
    mkdirSync(join(w.data, "knowledge"), { recursive: true });
    writeFileSync(join(w.data, "knowledge/knowledge.db"), "knowledge database");
    writeFileSync(join(w.data, "saved-data-format.json"), '{"revision":1}');
  }

  it("says plainly when the new bundle changes the saved data, copies it first, and still switches", () => {
    const { w, v2 } = setup(false);
    seedData(w);
    const before = treeDigest(w.data);
    const sentence =
      "The bundle you are switching to (0.8.17-fork.2) CHANGES your saved data: the database (3 to 4 migrations). Once it has run, the running bundle (0.8.16-fork.3) refuses to open the data.";
    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts("changes", sentence)])]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("the running bundle (0.8.16-fork.3) refuses to open the data");
    expect(readResult(w.apps).savedData).toBe(sentence);
    const copy = String(readResult(w.apps).dataBackup);
    expect(copy).toContain("/data-backup");
    expect(treeDigest(copy)).toBe(before);
    expect(readFileSync(join(copy, "firstmate.db-wal"), "utf8")).toBe("write-ahead log");
    expect(readFileSync(join(copy, "knowledge/knowledge.db"), "utf8")).toBe("knowledge database");
    expect(treeDigest(w.data)).toBe(before);
    // The copy comes with the app stopped, before any job's file is written and before v2 starts.
    const log = readFileSync(String(readResult(w.apps).log), "utf8");
    const at = (text: string) => log.indexOf(text);
    // The plan line also names the wait; the stop's own line starts with the prefix.
    expect(at("app-switch: the app's own programs have left")).toBeGreaterThan(-1);
    expect(at("copied the database")).toBeGreaterThan(
      at("app-switch: the app's own programs have left"),
    );
    expect(at("copied the database")).toBeLessThan(at("app-switch: pointed:"));
    expect(at("copied the database")).toBeLessThan(at("started agent"));
  });

  it("takes no copy of the saved data when the format is unchanged", () => {
    const { w, v2 } = setup(false);
    seedData(w);
    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]);
    expect(r.status, r.stderr).toBe(0);
    expect(readResult(w.apps).dataBackup).toBe("");
    expect(
      existsSync(join(w.apps, ".switch")) &&
        readdirSync(join(w.apps, ".switch")).some((n) =>
          existsSync(join(w.apps, ".switch", n, "data-backup")),
        ),
    ).toBe(false);
  });

  it("writes no job's file and starts the agents again when the copy cannot be made", async () => {
    const { w, v2 } = setup(false);
    const v1 = join(w.apps, "Infinitary.app");
    seedData(w);
    chmodSync(join(w.data, "firstmate.db"), 0o000);
    await ready(w, 2);
    const runFile = readFileSync(join(w.root, `${RUN}.plist`), "utf8");
    try {
      const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts("changes", "changes")])]);
      expect(r.status, r.stderr + r.stdout).toBe(1);
      expect(readResult(w.apps).state).toBe("failed");
      expect(readFileSync(join(w.root, `${RUN}.plist`), "utf8")).toBe(runFile);
      expect(jobBundle(w)).toBe(v1);
      expect(bundlesIn(w.side)).toEqual(["Infinitary-0.8.17-fork.2.app"]);
      expect(starts(v1).filter((l) => l.includes("args=run")).length).toBe(2);
    } finally {
      chmodSync(join(w.data, "firstmate.db"), 0o600);
    }
  });

  it("refuses a switch to a bundle the record already outgrew, and one whose facts are unknown", () => {
    const { w, v2 } = setup(false);
    const refuses = sh(w, [
      "switch",
      v2,
      ...options(w, [...probe, ...facts("refuses", "v2 would refuse the saved data now")]),
    ]);
    expect(refuses.status).toBe(1);
    expect(refuses.stderr).toContain("v2 would refuse the saved data now");
    const unknown = sh(w, [
      "switch",
      v2,
      ...options(w, [...probe, ...facts("unknown", "facts unreadable")]),
    ]);
    expect(unknown.status).toBe(1);
    expect(unknown.stderr).toContain("--accept-unknown-format");
    expect(jobBundle(w)).toBe(join(w.apps, "Infinitary.app"));
    const accepted = sh(w, [
      "switch",
      v2,
      "--accept-unknown-format",
      ...options(w, [...probe, ...facts("unknown", "facts unreadable")]),
    ]);
    expect(accepted.status, accepted.stderr).toBe(0);
  });

  it("stops nothing and writes no job's file when the window will not quit, leaving v1 running", async () => {
    const w = world();
    const v2 = join(w.side, "Infinitary-0.8.17-fork.2.app");
    makeBundle(v2, "0.8.17-fork.2");
    addAnswers(v2);
    const v1 = join(w.apps, "Infinitary.app");
    // A window that ignores the quit, as an app stuck in a dialog does.
    writeFileSync(join(v1, "Contents/MacOS/Infinitary.ignore-term"), "");
    startV1(w);
    await ready(w, 3);

    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]);

    expect(r.status).toBe(1);
    expect(r.stdout).toContain("the window did not quit within 3s");
    expect(jobBundle(w)).toBe(v1);
    expect(bundlesIn(w.apps)).toEqual([".switch", "Infinitary.app"]);
    expect(bundlesIn(w.side)).toEqual(["Infinitary-0.8.17-fork.2.app"]);
    expect(readResult(w.apps).state).toBe("failed");
    // The quit comes first, so neither agent was stopped or started again.
    expect(starts(v1)).toHaveLength(3);
  });

  it("waits for the app's own programs to leave v1's folder and writes no job's file while one still runs", async () => {
    const w = world();
    const v2 = join(w.side, "Infinitary-0.8.17-fork.2.app");
    makeBundle(v2, "0.8.17-fork.2");
    addAnswers(v2);
    const v1 = join(w.apps, "Infinitary.app");
    // The agents ignore the stop, as a run busy with a tool call can.
    writeFileSync(join(v1, "Contents/MacOS/Infinitary.ignore-term"), "");
    startV1(w, { window: false });
    await ready(w, 2);
    const runFile = readFileSync(join(w.root, `${RUN}.plist`), "utf8");

    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts(), "--stop-timeout", "2"])]);

    expect(r.status).toBe(1);
    expect(r.stdout).toContain("still running from");
    expect(readFileSync(join(w.root, `${RUN}.plist`), "utf8")).toBe(runFile);
    expect(jobBundle(w)).toBe(v1);
    expect(existsSync(join(w.apps, ".switch/live"))).toBe(false);
    expect(bundlesIn(w.apps)).toEqual([".switch", "Infinitary.app"]);
    expect(bundlesIn(w.side)).toEqual(["Infinitary-0.8.17-fork.2.app"]);
    expect(readResult(w.apps).state).toBe("failed");
  });

  // Intent (the part's third point; FORK-429, FORK-956): a load run is built to outlive the app, and
  // since no folder is renamed under it, it no longer refuses or delays a switch.
  it("switches while a load run and its supervisor run from v1's folder, and leaves both running there", async () => {
    const { w, v2 } = setup(false);
    const v1 = join(w.apps, "Infinitary.app");
    await ready(w, 2);
    const loadRun = startLoadRun(w, 60);
    const supervisor = startSupervisor(w);

    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]);

    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(readResult(w.apps).state).toBe("switched");
    expect(jobBundle(w)).toBe(v2);
    expect(alive(loadRun)).toBe(true);
    expect(alive(supervisor)).toBe(true);
    // Both still run from the folder they started in, under the name it had.
    expect(
      psFrom(v1)
        .map((l) => Number(l.split(/\s+/)[0]))
        .sort(),
    ).toEqual([loadRun, supervisor].sort());
    expect(starts(v1)).toHaveLength(2);
  });

  // Intent (FORK-2110): on Dec 30 and 31 four switches on a home ended failed because the crash
  // reporter of an earlier run was still alive, held by a server a task had left running.
  it("ends a crash reporter the stopped agents left, on a switch and on a rollback, one that ignores the stop too", async () => {
    const { w, v2 } = setup(false);
    const v1 = join(w.apps, "Infinitary.app");
    await ready(w, 2);
    const left = startCrashReporter(w, v1);
    await until(() => psFrom(v1).length === 3);

    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]);

    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(readResult(w.apps).state).toBe("switched");
    expect(jobBundle(w)).toBe(v2);
    expect(alive(left)).toBe(false);
    expect(r.stdout).toContain(`ended the crash reporter the app left running (pid ${left})`);

    const stubborn = startCrashReporter(w, v2, true);
    await until(() => psFrom(v2).length === 3);

    const back = sh(w, ["rollback", ...options(w, [...probe, ...facts()])]);

    expect(back.status, back.stderr + back.stdout).toBe(0);
    expect(jobBundle(w)).toBe(v1);
    expect(alive(stubborn)).toBe(false);
  });

  // Intent (FORK-2110, seen by FORK-2250): at 11:42 PM on Dec 31 a switch ended failed because the
  // app's git cleanup of a repository ran past the stop. Git stopped part way can leave a lock that
  // fails later cleanups, so the switch goes on and the cleanup finishes. The command lines are that
  // run's own, and the second cleanup's are git's after a commit.
  it("switches while a git cleanup outlives the agents, and leaves every git of it running", async () => {
    const { w, v2 } = setup(false);
    const v1 = join(w.apps, "Infinitary.app");
    await ready(w, 2);
    const without = ["prefetch", "loose-objects", "incremental-repack", "rerere-gc"];
    startGits(v1, [
      [
        "bin",
        ...["-C", join(w.root, "Application Support/fleet/a project/.git")],
        ...without.flatMap((task) => ["-c", `maintenance.${task}.enabled=false`]),
        ...["-c", "gc.autoDetach=false", "maintenance", "run", "--auto", "--quiet"],
      ],
      ["git-core", "gc", "--auto", "--quiet", "--no-detach", "--skip-foreground-tasks"],
      ["git-core", "prune", "--expire", "2.weeks.ago", "--no-progress"],
    ]);
    startGits(v1, [
      ["git-core", "maintenance", "run", "--auto", "--quiet", "--detach"],
      ["git-core", "gc", "--auto", "--quiet", "--no-detach", "--skip-foreground-tasks"],
      ["git-core", "repack", "-d", "-l", "-q", "--no-write-bitmap-index"],
      ["git-core", "pack-objects", "--local", "--quiet", "--delta-base-offset", "--all"],
    ]);
    const gits = () => psFrom(v1).filter((l) => l.includes("Contents/Resources/git/"));
    await until(() => gits().length === 7);
    const before = gits();

    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]);

    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(readResult(w.apps).state).toBe("switched");
    expect(jobBundle(w)).toBe(v2);
    expect(psFrom(v1)).toEqual(before);
    expect(r.stdout).toContain("left the app's git cleanup to finish");
  });

  it("still waits for a git of the app that is no cleanup, and ends no crash reporter while it runs", async () => {
    const { w, v2 } = setup(false);
    const v1 = join(w.apps, "Infinitary.app");
    await ready(w, 2);
    const reporter = startCrashReporter(w, v1);
    const folder = join(w.root, "fleet/a project");
    startGits(v1, [["bin", "-C", folder, "fetch", "--no-auto-maintenance", "origin"]]);
    await until(() => psFrom(v1).length === 4);

    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts(), "--stop-timeout", "2"])]);

    expect(r.status, r.stderr + r.stdout).toBe(1);
    expect(readResult(w.apps).state).toBe("failed");
    expect(jobBundle(w)).toBe(v1);
    const log = `${r.stderr}${r.stdout}`;
    expect(log).toContain("fetch --no-auto-maintenance origin");
    expect(log).not.toContain("chrome_crashpad_handler");
    expect(alive(reporter)).toBe(true);
  });

  it("--wait-idle waits for nothing: the switch ends while the load run still runs", async () => {
    const { w, v2 } = setup(false);
    await ready(w, 2);
    const loadRun = startLoadRun(w, 60);

    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts(), "--wait-idle", "20"])]);

    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout).toContain("--wait-idle waits for nothing");
    expect(readResult(w.apps).state).toBe("switched");
    expect(alive(loadRun)).toBe(true);
  });

  it("refuses a second switch inside --min-gap and --force skips the gap", async () => {
    const { w, v2 } = setup(false);
    await ready(w, 2);
    mkdirSync(join(w.apps, ".switch"), { recursive: true });
    writeFileSync(join(w.apps, ".switch/last-finished"), "");

    const refused = sh(w, ["switch", v2, ...options(w, [...probe, ...facts(), "--min-gap", "2h"])]);
    expect(refused.status, refused.stderr).toBe(2);
    expect(refused.stderr).toContain("--min-gap 2h");
    expect(jobBundle(w)).toBe(join(w.apps, "Infinitary.app"));

    const forced = sh(w, [
      "switch",
      v2,
      ...options(w, [...probe, ...facts(), "--min-gap", "2h", "--force"]),
    ]);
    expect(forced.status, forced.stderr + forced.stdout).toBe(0);
    expect(jobBundle(w)).toBe(v2);
  });

  it("is not switched when the run agent will not start", async () => {
    const { w, v2 } = setup(false);
    await ready(w, 2);
    const wrapper = join(w.root, "bin/launchctl-no-run");
    writeFileSync(
      wrapper,
      `#!/bin/bash\n[[ "$1" == bootstrap && "$3" == *".run.plist" ]] && exit 5\nexec "${launchctl(w)}" "$@"\n`,
    );
    chmodSync(wrapper, 0o755);

    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts(), "--launchctl", wrapper])]);

    expect(r.status).not.toBe(0);
    expect(r.stdout).toContain("could NOT start agent");
    expect(readResult(w.apps).state).not.toBe("switched");
  });

  it("reverses itself once when v2 does not answer, keeping both bundles and v1's agents running", async () => {
    const { w, v2 } = setup();
    const v1 = join(w.apps, "Infinitary.app");
    rmAnswers(v2);
    await ready(w, 3);
    const files = [RUN, WORK].map((label) => join(w.root, `${label}.plist`));
    const before = files.map((file) => readFileSync(file, "utf8"));

    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]);

    expect(r.status, r.stderr + r.stdout).toBe(3);
    expect(jobBundle(w, RUN)).toBe(v1);
    expect(jobBundle(w, WORK)).toBe(v1);
    // The return puts each job's file back as the switch found it, byte for byte.
    expect(files.map((file) => readFileSync(file, "utf8"))).toEqual(before);
    expect(realpathSync(join(w.apps, ".switch/live"))).toBe(v1);
    expect(bundlesIn(w.apps)).toEqual([".switch", "Infinitary.app"]);
    expect(bundlesIn(w.side)).toEqual(["Infinitary-0.8.17-fork.2.app"]);
    expect(readResult(w.apps)).toMatchObject({
      state: "rolled-back",
      windowWasOpen: true,
      liveBundle: v1,
    });
    expect(starts(v1).filter((l) => l.includes("args=run")).length).toBe(2);
    expect(starts(v1).filter((l) => l.endsWith("args=")).length).toBe(2);
    // The reverse does not itself reverse: v2's agents ran once and were stopped, not restarted.
    expect(starts(v2).filter((l) => l.includes("args=run")).length).toBe(1);
    expect(psFrom(v2)).toEqual([]);

    // The reversed switch replaced nothing, so there is nothing for rollback to undo.
    const back = sh(w, ["rollback", ...options(w, [...probe, ...facts()])]);
    expect(back.status).toBe(1);
    expect(back.stderr).toContain("no earlier completed switch");
  });

  // Intent (the part's fifth point): a rollback returns by folder, as the switch went.
  it("rolls back by hand with the same command, after a good switch: the jobs start from v1's folder again", async () => {
    const { w, v2 } = setup();
    const v1 = join(w.apps, "Infinitary.app");
    await ready(w, 3);
    expect(sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]).status).toBe(0);
    expect(sh(w, ["live", ...options(w)]).stdout).toBe(`${v2}\n`);

    const back = sh(w, ["rollback", ...options(w, [...probe, ...facts()])]);

    expect(back.status, back.stderr + back.stdout).toBe(0);
    expect(jobBundle(w, RUN)).toBe(v1);
    expect(jobBundle(w, WORK)).toBe(v1);
    expect(sh(w, ["live", ...options(w)]).stdout).toBe(`${v1}\n`);
    expect(psFrom(v2)).toEqual([]);
    expect(
      psFrom(v1)
        .map((l) => l.replace(/^\d+\s+/, ""))
        .sort(),
    ).toEqual([programOf(v1), `${programOf(v1)} run`, `${programOf(v1)} work run`]);
    expect(readResult(w.apps)).toMatchObject({ state: "switched", from: v2, to: v1 });
    // The same command by name: switching to the newer build again is that switch.
    expect(sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]).status).toBe(0);
    expect(jobBundle(w)).toBe(v2);
    // Three switches on, both builds are in the folders they began in.
    expect(marker(v1)).toBe("0.8.16-fork.3");
    expect(marker(v2)).toBe("0.8.17-fork.2");
    expect(bundlesIn(w.apps)).toEqual([".switch", "Infinitary.app"]);
    expect(bundlesIn(w.side)).toEqual(["Infinitary-0.8.17-fork.2.app"]);
  });

  // Intent (FORK-797): the switch-back command a failed switch prints works at once, inside the
  // two-hour gap that the failed run itself started, once the processes it says to end are gone.
  it("says failed, naming the new bundle as still live, when the switch back cannot stop it, and prints a command that goes back at once", async () => {
    const { w, v2 } = setup();
    const v1 = join(w.apps, "Infinitary.app");
    rmAnswers(v2);
    // The new bundle ignores the quit, so the reverse cannot stop it.
    writeFileSync(join(v2, "Contents/MacOS/Infinitary.ignore-term"), "");
    await ready(w, 3);

    const quick = [...probe, ...facts(), "--answer-timeout", "3", "--stop-timeout", "3"];
    const r = sh(w, ["switch", v2, ...options(w, quick)]);

    expect(r.status, r.stderr + r.stdout).toBe(1);
    const result = readResult(w.apps);
    expect(result).toMatchObject({ state: "failed", replacedBundle: v1, liveBundle: v2 });
    expect(String(result.reason)).toContain(
      "the jobs still start from Infinitary-0.8.17-fork.2.app (0.8.17-fork.2)",
    );
    expect(jobBundle(w)).toBe(v2);

    // Run while these are left, the command would stop at them again, so the message names them first.
    // It never starts an agent it did not find loaded, so the message keeps the reader from unloading one.
    expect(String(result.reason)).toContain(
      "first end by process id what still runs from Infinitary-0.8.17-fork.2.app",
    );
    expect(String(result.reason)).toContain("leave the run and work agents loaded");
    killFrom(v2);
    // FORK-797 and FORK-765: a kept fix the old build lacks must not make the printed way back fail.
    expect(sh(w, ["fix", "add", "run-freeze", "b".repeat(40), ...options(w)]).status).toBe(0);
    const printed = /scripts\/app-switch\.sh rollback.*$/.exec(String(result.reason))?.[0];
    expect(printed).toBeDefined();
    const back = run(
      "bash",
      ["-c", `${printed} "$@"`, "_", ...options(w, [...quick, "--min-gap", "2h"])],
      { ...process.env, HOME: w.home },
    );
    expect(back.status, back.stderr + back.stdout).toBe(0);
    expect(jobBundle(w)).toBe(v1);
  });

  // Intent (FORK-797): the way back a switch prints works at once. Its job writes the result before
  // it lets go of the lock, and on a busy Mac the next command came in between and was refused.
  it("returns only once its job let go of the lock, so a command run right after is not refused", async () => {
    const { w, v2 } = setup(false);
    await ready(w, 2);
    const bin = join(w.root, "slow-bin");
    mkdirSync(bin);
    // The link to the run folder is the job's first step after its result file.
    writeFileSync(
      join(bin, "ln"),
      '#!/bin/bash\n[[ "$2" != */.switch/2* ]] || sleep 3\nexec /bin/ln "$@"\n',
    );
    chmodSync(join(bin, "ln"), 0o755);

    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])], {
      PATH: `${bin}:${process.env.PATH}`,
    });

    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(existsSync(join(w.apps, ".switch/lock"))).toBe(false);
  });

  // Intent (FORK-793): on Dec 18 a switch from fork.10 to fork.11 ended failed with fork.11 live, and
  // rollback would have installed fork.5, the bundle the switch before it replaced.
  it("rolls back a failed switch that left v2 live to the bundle it replaced, past later runs that replaced nothing", async () => {
    const w = world("0.8.18-fork.5");
    const fork5 = join(w.apps, "Infinitary.app");
    const fork10 = join(w.side, "Infinitary-0.8.18-fork.10.app");
    const fork11 = join(w.side, "Infinitary-0.8.18-fork.11.app");
    makeBundle(fork10, "0.8.18-fork.10");
    makeBundle(fork11, "0.8.18-fork.11");
    addAnswers(fork5);
    addAnswers(fork10);
    writeFileSync(join(fork11, "Contents/MacOS/Infinitary.ignore-term"), "");
    startV1(w, { window: false });
    await ready(w, 2);
    const quick = options(w, [
      ...probe,
      ...facts(),
      "--answer-timeout",
      "3",
      "--stop-timeout",
      "3",
    ]);
    expect(sh(w, ["switch", fork10, ...quick]).status).toBe(0);

    expect(sh(w, ["switch", fork11, ...quick]).status).toBe(1);
    expect(readResult(w.apps)).toMatchObject({ state: "failed", replacedBundle: fork10 });
    expect(jobBundle(w)).toBe(fork11);

    // fork.11 still cannot be stopped, so switching back by name fails before any job's file is written.
    expect(sh(w, ["switch", fork10, ...quick]).status).toBe(1);
    expect(readResult(w.apps)).toMatchObject({ state: "failed", answered: "not tried" });
    mkdirSync(join(w.apps, ".switch/lock"));
    writeFileSync(join(w.apps, ".switch/lock/pid"), String(process.pid));
    expect(sh(w, ["switch", fork10, ...quick]).status).toBe(2);
    expect(readResult(w.apps).state).toBe("refused");
    rmSync(join(w.apps, ".switch/lock"), { recursive: true });

    killFrom(fork11);
    const back = sh(w, ["rollback", ...quick]);

    expect(back.status, back.stderr + back.stdout).toBe(0);
    expect(jobBundle(w)).toBe(fork10);
    expect(marker(fork5)).toBe("0.8.18-fork.5");
    expect(bundlesIn(w.side)).toEqual([
      "Infinitary-0.8.18-fork.10.app",
      "Infinitary-0.8.18-fork.11.app",
    ]);
  });

  it("reads the same target from the records an earlier script left, and refuses by name when that bundle is gone", () => {
    const w = world("0.8.18-fork.11");
    const fork5 = join(w.side, "Infinitary-0.8.18-fork.5.app");
    const fork10 = join(w.side, "Infinitary-0.8.18-fork.10.app");
    makeBundle(fork5, "0.8.18-fork.5");
    makeBundle(fork10, "0.8.18-fork.10");
    // The last two records of Dec 18 on that Mac, and the links the script left beside them.
    const switched = recordRun(w, "20261218-001912-80618", {
      state: "switched",
      finishedAt: "2026-12-18T08:19:40Z",
      to: fork10,
      replacedBundle: fork5,
      answered: "yes: v2 answered twice within 120s",
    });
    const failed = recordRun(w, "20261218-091823-88405", {
      state: "failed",
      finishedAt: "2026-12-18T17:21:32Z",
      to: join(w.side, "Infinitary-0.8.18-fork.11.app"),
      replacedBundle: fork10,
      answered: "no: v2 did not answer within 120s",
    });
    symlinkSync(switched, join(w.apps, ".switch/last-switched"));
    symlinkSync(failed, join(w.apps, ".switch/last"));

    const plan = sh(w, ["rollback", "--dry-run", ...options(w, [...probe, ...facts()])]);
    expect(plan.status, plan.stderr).toBe(0);
    expect(plan.stdout).toContain(`rolling back to ${fork10},`);

    renameSync(fork10, join(w.root, "moved-away.app"));
    const refused = sh(w, ["rollback", ...options(w, [...probe, ...facts()])]);
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain(fork10);
    expect(marker(join(w.apps, "Infinitary.app"))).toBe("0.8.18-fork.11");
    expect(marker(fork5)).toBe("0.8.18-fork.5");
  });

  // Intent (FORK-797): rollback refuses and says why when a newer switch run ended with no result
  // record, instead of installing the build an earlier switch replaced.
  it.each([
    ["its own job", ["--detach"]],
    ["a run by hand", ["--foreground"]],
  ])(
    "refuses to roll back past a switch cut off after it pointed the jobs, as %s, until a newer switch is recorded",
    async (_name, how) => {
      const w = world("0.8.18-fork.2");
      const fork2 = join(w.apps, "Infinitary.app");
      const fork1 = join(w.side, "Infinitary-0.8.18-fork.1.app");
      const fork3 = join(w.side, "Infinitary-0.8.18-fork.3.app");
      makeBundle(fork1, "0.8.18-fork.1");
      makeBundle(fork3, "0.8.18-fork.3");
      addAnswers(fork2);
      recordRun(w, "20261214-040336-9166", {
        state: "switched",
        finishedAt: "2026-12-14T12:04:26Z",
        to: fork2,
        replacedBundle: fork1,
        answered: "yes: v2 answered twice within 120s",
      });
      startV1(w, { window: false });
      await ready(w, 2);
      const rehearsal = options(w, [...probe, ...facts()]);

      // fork.3 never answers, so the switch is still waiting for it, past its pointing, when it is killed.
      spawn(
        "bash",
        [appSwitchScript, "switch", fork3, ...how, ...rehearsal, "--answer-timeout", "50"],
        {
          detached: true,
          stdio: "ignore",
          env: { ...process.env, HOME: w.home },
        },
      ).unref();
      await until(() => psFrom(fork3).length === 2);
      const lock = join(w.apps, ".switch/lock/pid");
      const pid = Number(readFileSync(lock, "utf8"));
      const during = sh(w, ["rollback", ...rehearsal]);
      expect(during.status, during.stderr).toBe(2);
      expect(during.stderr).toContain("still running");

      process.kill(pid, "SIGKILL");
      await until(() => run("ps", ["-p", String(pid)]).status !== 0);
      const cutOff = readdirSync(join(w.apps, ".switch")).find(
        (n) => /^\d{8}-/.test(n) && n !== "20261214-040336-9166",
      );
      const running = psFrom(fork3);
      const refused = sh(w, ["rollback", ...rehearsal]);
      expect(refused.status, refused.stdout).toBe(1);
      expect(refused.stderr).toContain(join(w.apps, ".switch", String(cutOff)));
      expect(refused.stderr).toContain("cut off before it wrote its result");
      // A run by hand writes its log to the terminal, so only the job's own log holds the line.
      if (how.includes("--detach"))
        expect(refused.stderr).toContain(
          "its log last says: the jobs now start from Infinitary-0.8.18-fork.3.app",
        );
      expect(jobBundle(w)).toBe(fork3);
      expect(marker(fork1)).toBe("0.8.18-fork.1");
      expect(psFrom(fork3)).toEqual(running);

      // Going back by name, to the build that still sits in the app folder.
      expect(sh(w, ["switch", fork2, ...rehearsal]).status).toBe(0);
      const plan = sh(w, ["rollback", "--dry-run", ...rehearsal]);
      expect(plan.status, plan.stderr).toBe(0);
      expect(plan.stdout).toContain(`rolling back to ${fork3},`);
    },
  );

  // Intent (FORK-797): the records the Dec 12 switch left, cut off after it renamed fork.4 away, when
  // rollback would have installed fork.3. That folder is still there and must not block a rollback now.
  it("names the cut-off run of Dec 12 and what its log says it renamed, and looks past it once later runs are recorded", () => {
    const w = world("0.8.18-fork.1");
    const fork3 = join(w.side, "Infinitary-0.8.17-fork.3.app");
    const later = join(w.side, "Infinitary-0.8.18-fork.1-2.app");
    makeBundle(fork3, "0.8.17-fork.3");
    makeBundle(later, "0.8.18-fork.1");
    recordRun(w, "20261212-123236-23798", {
      state: "failed",
      finishedAt: "2026-12-12T20:35:44Z",
      replacedBundle: fork3,
      answered: "no: v2 did not answer within 120s",
    });
    const cutOff = join(w.apps, ".switch/20261212-164719-41999");
    mkdirSync(cutOff);
    const log = join(cutOff, "switch.log");
    writeFileSync(
      log,
      [
        "app-switch: stopped agent com.getinfinitary.infinitary.work",
        "app-switch: renamed: Infinitary-0.8.17-fork.4.app is the bundle that ran; Infinitary.app is now 0.8.18-fork.1",
        "app-switch: started agent com.getinfinitary.infinitary.run",
        "app-switch: started agent com.getinfinitary.infinitary.work",
        "app-switch: reopened the window\n",
      ].join("\n"),
    );
    const lastWrite = new Date("2026-12-13T00:47:30Z");
    utimesSync(log, lastWrite, lastWrite);

    const refused = sh(w, ["rollback", "--dry-run", ...options(w, [...probe, ...facts()])]);
    expect(refused.status, refused.stdout).toBe(1);
    expect(refused.stderr).toContain(cutOff);
    expect(refused.stderr).toContain("Infinitary-0.8.17-fork.4.app is the bundle that ran");

    recordRun(w, "20261212-202603-4974", {
      state: "switched",
      finishedAt: "2026-12-13T04:26:27Z",
      replacedBundle: later,
      answered: "yes: v2 answered twice within 120s",
    });
    const plan = sh(w, ["rollback", "--dry-run", ...options(w, [...probe, ...facts()])]);
    expect(plan.status, plan.stderr).toBe(0);
    expect(plan.stdout).toContain(`rolling back to ${later},`);
  });

  it("a refusal inside the one-shot job still writes its result and unloads the job, and rollback still finds the last switch", async () => {
    const { w, v2 } = setup(false);
    const v1 = join(w.apps, "Infinitary.app");
    await ready(w, 2);
    expect(sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]).status).toBe(0);
    const before = readResult(w.apps);
    expect(before.state).toBe("switched");

    // A job whose verification fails: the same flags the job gets.
    writeFileSync(join(v1, "Contents/FAIL_CODESIGN"), "");
    const dir = join(w.apps, ".switch/refused");
    const label = "test.infinitary.appswitch.job";
    const r = sh(w, [
      "switch",
      v1,
      "--foreground",
      "--run-dir",
      dir,
      "--job-label",
      label,
      ...options(w, [...probe, ...facts()]),
    ]);
    expect(r.status).toBe(1);
    expect(JSON.parse(readFileSync(join(dir, "result.json"), "utf8")).state).toBe("refused");
    expect(readResult(w.apps).state).toBe("refused");
    rmFile(join(v1, "Contents/FAIL_CODESIGN"));

    const back = sh(w, ["rollback", ...options(w, [...probe, ...facts()])]);
    expect(back.status, back.stderr + back.stdout).toBe(0);
    expect(jobBundle(w)).toBe(v1);
  });

  it("a second switch while one runs is refused without removing the first one's lock", async () => {
    const { w, v2 } = setup(false);
    await ready(w, 2);
    mkdirSync(join(w.apps, ".switch/lock"), { recursive: true });
    // This test process stands in for the switch that holds the lock.
    writeFileSync(join(w.apps, ".switch/lock/pid"), String(process.pid));

    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]);

    expect(r.status, r.stderr + r.stdout).toBe(2);
    expect(readResult(w.apps).state).toBe("refused");
    expect(readFileSync(join(w.apps, ".switch/lock/pid"), "utf8")).toBe(String(process.pid));
    expect(jobBundle(w)).toBe(join(w.apps, "Infinitary.app"));
  });

  it("refuses when a loaded agent runs a program that is no kept build's own", async () => {
    const w = world();
    const v2 = join(w.side, "Infinitary-0.8.17-fork.2.app");
    makeBundle(v2, "0.8.17-fork.2");
    mkdirSync(join(w.root, "elsewhere"));
    const other = join(w.root, "elsewhere/stub");
    copyFileSync(stub, other);
    const plist = join(w.root, "run.plist");
    writeFileSync(
      plist,
      `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>Label</key><string>${RUN}</string><key>RunAtLoad</key><true/><key>ProgramArguments</key><array><string>${other}</string></array></dict></plist>`,
    );
    expect(run(launchctl(w), ["bootstrap", "gui/501", plist]).status).toBe(0);

    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]);

    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`agent ${RUN} runs ${other}`);
    expect(readFileSync(plist, "utf8")).toContain(`<string>${other}</string>`);
    expect(psFrom(join(w.root, "elsewhere"))).toHaveLength(1);
  });

  it("refuses a bundle outside the side folder", () => {
    const { w } = setup(false);
    const elsewhere = join(w.root, "dist/Infinitary-0.8.17.app");
    makeBundle(elsewhere, "0.8.17");
    const r = sh(w, ["switch", elsewhere, ...options(w, [...probe, ...facts()])]);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("is not in");
  });

  it("--dry-run prints the plan and changes nothing", async () => {
    const { w, v2 } = setup();
    await ready(w, 3);
    const before = treeDigest(w.apps);
    const r = sh(w, ["switch", v2, "--dry-run", ...options(w, [...probe, ...facts()])]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("dry run: nothing was changed");
    expect(r.stdout).toContain("reopen the window");
    expect(treeDigest(w.apps)).toBe(before);
    expect(statSync(join(w.apps, "Infinitary.app")).isDirectory()).toBe(true);
  });
});

// Intent (the part's sixth point): the other scripts and a program outside read which build is
// live from one place, and launchd's own answer comes before the switch's link, because the app
// writes a job's file without this script when it updates a computer that runs work.
describe.skipIf(!onMac)("scripts/app-switch.sh live", () => {
  it("is Infinitary.app in the app folder on a Mac no switch by folder has run on", () => {
    const w = world();
    const r = sh(w, ["live", ...options(w)]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toBe(`${join(w.apps, "Infinitary.app")}\n`);
  });

  it("is the folder the switch's link names when no job is loaded, and the folder launchd starts the run from when one is", () => {
    const w = world();
    const linked = join(w.side, "Infinitary-0.8.17-fork.2.app");
    const loaded = join(w.side, "Infinitary-0.8.18-fork.1.app");
    makeBundle(linked, "0.8.17-fork.2");
    makeBundle(loaded, "0.8.18-fork.1");
    mkdirSync(join(w.apps, ".switch"));
    symlinkSync(linked, join(w.apps, ".switch/live"));
    expect(sh(w, ["live", ...options(w)]).stdout).toBe(`${linked}\n`);

    const file = jobFile(join(w.root, `${RUN}.plist`), RUN, loaded, ["run"]);
    expect(run(launchctl(w), ["bootstrap", "gui/501", file]).status).toBe(0);
    expect(sh(w, ["live", ...options(w)]).stdout).toBe(`${loaded}\n`);
  });
});

describe.skipIf(!onMac)("scripts/app-switch.sh --repo through a linked folder", () => {
  function linked(w: World, source: string) {
    const link = join(w.root, "linked-checkout");
    symlinkSync(source, link);
    return link;
  }

  it("still runs the signing check: a bundle without this Mac's identity fails verify", () => {
    const w = world();
    const b = join(w.side, "Infinitary-0.8.17.app");
    makeBundle(b, "0.8.17");
    const link = linked(w, resolve("."));
    const r = sh(w, [
      "verify",
      b,
      "--repo",
      link,
      "--app-dir",
      w.apps,
      "--side-dir",
      w.side,
      "--codesign",
      join(tools, "codesign"),
    ]);
    expect(r.status, r.stdout).toBe(1);
    expect(r.stderr).toContain("local code identity");
  });

  it("fails when the signing helper runs nothing, instead of passing", () => {
    const w = world();
    const b = join(w.side, "Infinitary-0.8.17.app");
    makeBundle(b, "0.8.17");
    const empty = join(w.root, "empty-checkout");
    mkdirSync(join(empty, "scripts"), { recursive: true });
    writeFileSync(join(empty, "scripts/verify-local-codesign.mjs"), "// prints nothing\n");
    const r = sh(w, [
      "verify",
      b,
      "--repo",
      empty,
      "--app-dir",
      w.apps,
      "--side-dir",
      w.side,
      "--codesign",
      join(tools, "codesign"),
    ]);
    expect(r.status, r.stdout).toBe(1);
    expect(r.stderr).toContain("ran nothing");
  });

  it("still reads the saved-data facts through the link, not 'could not be read at all'", () => {
    const w = world();
    const b = join(w.side, "Infinitary-0.8.17.app");
    makeBundle(b, "0.8.17");
    const link = linked(w, resolve("."));
    const r = sh(w, [
      "facts",
      b,
      "--repo",
      link,
      "--app-dir",
      w.apps,
      "--side-dir",
      w.side,
      "--data-dir",
      w.data,
    ]);
    expect(r.stdout).not.toContain("could not be read at all");
  });

  it("each helper runs its main when started through a linked path", () => {
    const w = world();
    const link = linked(w, resolve("."));
    for (const helper of ["saved-data-facts.mjs", "verify-local-codesign.mjs"]) {
      const r = run("node", [join(link, "scripts", helper), "--nothing-here"]);
      expect(`${r.stdout}${r.stderr}`, helper).not.toBe("");
    }
  });
});
