import { execFileSync, spawn, spawnSync } from "node:child_process";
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
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { BackgroundContext } from "../src/core/helper/background.ts";
import { retireStrays, writeInstalled } from "../src/core/helper/background.ts";
import { scratchDir } from "./helpers/scratchDirs.ts";

// Intent (FORK-168, direction d:fork-always-sign-and-install revision 4): scripts/app-switch.sh
// installs v2 whole beside the running v1 (in a side folder, because the app's own start-up
// deletes every other .app beside Infinitary.app), verifies it, switches by quitting the window and
// stopping both agents, renaming two bundles and starting v2 outside the app's own process
// tree, reverses itself when v2 does not answer, and deletes nothing. These cases run it on
// stand-in bundles (a tiny compiled program as the app's executables), a stand-in launchctl
// and open, and a scratch HOME: never the real agents, bundles or data folder.

vi.setConfig({ testTimeout: 60_000 });

const script = resolve("scripts/app-switch.sh");
const onMac = process.platform === "darwin";

const STUB_C = `
#include <stdio.h>
#include <stdlib.h>
#include <signal.h>
#include <unistd.h>
int main(int c, char **v) {
  char p[4096];
  snprintf(p, sizeof p, "%s.log", v[0]);
  FILE *f = fopen(p, "a");
  if (f) { fprintf(f, "start pid=%d args=", getpid()); for (int i = 1; i < c; i++) fprintf(f, "%s ", v[i]); fprintf(f, "\\n"); fclose(f); }
  snprintf(p, sizeof p, "%s.ignore-term", v[0]);
  if (access(p, F_OK) == 0) signal(SIGTERM, SIG_IGN);
  const char *child = getenv("STUB_CHILD");
  if (child) system(child);
  for (;;) pause();
}
`;

// Intent (FORK-874): the cases pass on a Mac whose tests run under a launchd daemon. The stand-in
// launchctl's jobs and the stand-in open's window start as plain background processes, never
// through nohup: in a daemon's session launchd can refuse nohup's detach ("Session adoption is only
// allowed in user domains"), and nohup then says "can't detach from console" and exits 127 without
// starting its program, so the switch cases that wait for v1's agents time out at ready().
const FAKE_LAUNCHCTL = `#!/bin/bash
# A launchctl for rehearsal: jobs are plain background processes recorded under ./state.
S="$(dirname "$0")/state"
mkdir -p "$S"
# macOS 15 writes plutil's missing-key error to standard output, which would never end the loop below.
get() { local v; if v="$(plutil -extract "$2" raw -o - "$1" 2>/dev/null)"; then printf '%s\\n' "$v"; fi; }
case "$1" in
  print)
    label="\${2##*/}"
    [[ -f "$S/$label.plist" ]] || exit 113
    plist="$(cat "$S/$label.plist")"
    printf 'gui/501/%s = {\\n\\tpath = %s\\n\\tprogram = %s\\n\\tstate = running\\n}\\n' "$label" "$plist" "$(get "$plist" ProgramArguments.0)"
    ;;
  bootout)
    label="\${2##*/}"
    [[ -f "$S/$label.plist" ]] || exit 113
    pid="$(cat "$S/$label.pid" 2>/dev/null || true)"
    [[ -z "$pid" ]] || kill -TERM "$pid" 2>/dev/null || true
    rm -f "$S/$label.plist" "$S/$label.pid"
    ;;
  bootstrap)
    plist="$3"
    label="$(get "$plist" Label)"
    [[ ! -f "$S/$label.plist" ]] || exit 5
    args=()
    i=0
    while v="$(get "$plist" "ProgramArguments.$i")"; [[ -n "$v" ]]; do args+=("$v"); i=$((i + 1)); done
    out="$(get "$plist" StandardOutPath)"
    [[ -n "$out" ]] || out=/dev/null
    envs=()
    for k in PATH HOME STUB_CHILD; do e="$(get "$plist" "EnvironmentVariables.$k")"; [[ -z "$e" ]] || envs+=("$k=$e"); done
    echo "$plist" >"$S/$label.plist"
    env "\${envs[@]}" "\${args[@]}" >>"$out" 2>&1 </dev/null &
    echo $! >"$S/$label.pid"
    ;;
  *) exit 1 ;;
esac
`;

const FAKE_OPEN = `#!/bin/bash
"$1/Contents/MacOS/Infinitary" >/dev/null 2>&1 </dev/null &
`;

const FAKE_CODESIGN = `#!/bin/bash
b="\${@: -1}"
[[ ! -e "$b/Contents/FAIL_CODESIGN" ]]
`;

const FAKE_IDENTITY = `#!/bin/bash
[[ ! -e "$1/Contents/FAIL_IDENTITY" ]]
`;

let tools = "";
let stub = "";

beforeAll(() => {
  if (!onMac) return;
  tools = scratchDir("app-switch-tools-");
  const c = join(tools, "stub.c");
  writeFileSync(c, STUB_C);
  stub = join(tools, "stub");
  execFileSync("cc", ["-o", stub, c]);
  for (const [name, body] of [
    ["launchctl", FAKE_LAUNCHCTL],
    ["open", FAKE_OPEN],
    ["codesign", FAKE_CODESIGN],
    ["identity", FAKE_IDENTITY],
  ] as const) {
    writeFileSync(join(tools, name), body);
    chmodSync(join(tools, name), 0o755);
  }
});

type World = { root: string; apps: string; side: string; data: string; home: string };
const worlds: World[] = [];

function plistXml(entries: Record<string, string>) {
  const body = Object.entries(entries)
    .map(([k, v]) => `<key>${k}</key><string>${v}</string>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict>${body}</dict></plist>`;
}

type BundleOptions = {
  build?: string;
  helperBuild?: string;
  frameworks?: boolean;
  helpers?: number;
  commit?: string;
};

/** A complete stand-in bundle: Info.plist, main executable, Electron Framework, four helpers. */
function makeBundle(path: string, version: string, options: BundleOptions = {}) {
  const build = options.build ?? "0.8.17";
  mkdirSync(join(path, "Contents/MacOS"), { recursive: true });
  mkdirSync(join(path, "Contents/Resources"), { recursive: true });
  writeFileSync(
    join(path, "Contents/Info.plist"),
    plistXml({
      CFBundleExecutable: "Infinitary",
      CFBundleShortVersionString: build,
      CFBundleVersion: build,
    }),
  );
  copyFileSync(stub, join(path, "Contents/MacOS/Infinitary"));
  chmodSync(join(path, "Contents/MacOS/Infinitary"), 0o755);
  writeFileSync(
    join(path, "Contents/Resources/self-map.json"),
    JSON.stringify({ version, commit: options.commit ?? "a".repeat(40) }),
  );
  writeFileSync(join(path, "Contents/Resources/marker"), version);
  if (options.frameworks !== false) {
    const fw = join(path, "Contents/Frameworks/Electron Framework.framework");
    mkdirSync(join(fw, "Resources"), { recursive: true });
    writeFileSync(join(fw, "Electron Framework"), "binary");
    chmodSync(join(fw, "Electron Framework"), 0o755);
    writeFileSync(join(fw, "Resources/Info.plist"), plistXml({ CFBundleVersion: "43.8.13" }));
  }
  const names = [
    "Infinitary Helper",
    "Infinitary Helper (GPU)",
    "Infinitary Helper (Plugin)",
    "Infinitary Helper (Renderer)",
  ];
  for (const name of names.slice(0, options.helpers ?? 4)) {
    const helper = join(path, "Contents/Frameworks", `${name}.app`);
    mkdirSync(join(helper, "Contents/MacOS"), { recursive: true });
    writeFileSync(
      join(helper, "Contents/Info.plist"),
      plistXml({ CFBundleExecutable: name, CFBundleVersion: options.helperBuild ?? build }),
    );
    writeFileSync(join(helper, "Contents/MacOS", name), "helper");
    chmodSync(join(helper, "Contents/MacOS", name), 0o755);
  }
}

function world(v1Version = "0.8.16-fork.3"): World {
  const root = realpathSync(scratchDir("app-switch-world-"));
  const w = {
    root,
    apps: join(root, "work/app"),
    side: join(root, "work/app-side"),
    data: join(root, "data"),
    home: join(root, "home"),
  };
  mkdirSync(w.apps, { recursive: true });
  mkdirSync(w.side, { recursive: true });
  mkdirSync(w.data, { recursive: true });
  mkdirSync(w.home, { recursive: true });
  makeBundle(join(w.apps, "Infinitary.app"), v1Version, { build: "0.8.16" });
  // Each world keeps its own jobs: the stand-in launchctl records them beside itself.
  mkdirSync(join(root, "bin"));
  copyFileSync(join(tools, "launchctl"), join(root, "bin/launchctl"));
  chmodSync(join(root, "bin/launchctl"), 0o755);
  worlds.push(w);
  return w;
}

const RUN = "test.infinitary.appswitch.run";
const WORK = "test.infinitary.appswitch.work";

function plistFor(w: World, label: string, args: string[]) {
  const file = join(w.root, `${label}.plist`);
  const program = join(w.apps, "Infinitary.app/Contents/MacOS/Infinitary");
  writeFileSync(
    file,
    `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>Label</key><string>${label}</string><key>RunAtLoad</key><true/><key>ProgramArguments</key><array><string>${program}</string>${args.map((a) => `<string>${a}</string>`).join("")}</array></dict></plist>`,
  );
  return file;
}

const launchctl = (w: World) => join(w.root, "bin/launchctl");

/**
 * Vitest's own limit cannot interrupt a synchronous child: without one here, a stuck script holds
 * this worker, and every file queued behind it, until the whole job's limit.
 */
function run(command: string, args: string[], env?: NodeJS.ProcessEnv) {
  const r = spawnSync(command, args, {
    encoding: "utf8",
    env,
    timeout: 45_000,
    killSignal: "SIGKILL",
  });
  if (r.error) throw r.error;
  return r;
}

/** v1 running as it does on the home: the run and work agents loaded, the window open. */
function startV1(w: World, options: { window?: boolean } = {}) {
  for (const [label, args] of [
    [RUN, ["run"]],
    [WORK, ["work", "run"]],
  ] as const) {
    const r = run(launchctl(w), ["bootstrap", "gui/501", plistFor(w, label, [...args])]);
    expect(r.status, r.stderr).toBe(0);
  }
  if (options.window !== false)
    spawn(join(w.apps, "Infinitary.app/Contents/MacOS/Infinitary"), [], {
      detached: true,
      stdio: "ignore",
    }).unref();
}

function psFrom(dir: string): string[] {
  const out = spawnSync("ps", ["-axo", "pid=,command="], { encoding: "utf8" }).stdout.split("\n");
  return out.map((l) => l.trim()).filter((l) => l.includes(`${dir}/`) && !l.includes("ps -axo"));
}

/** Waits until v1's stand-ins have each written their start line, so a later digest is steady. */
async function ready(w: World, starts: number) {
  const log = join(w.apps, "Infinitary.app/Contents/MacOS/Infinitary.log");
  await until(
    () => existsSync(log) && readFileSync(log, "utf8").split("\n").filter(Boolean).length >= starts,
  );
}

async function until(check: () => boolean, ms = 20_000) {
  const limit = Date.now() + ms;
  while (!check()) {
    if (Date.now() > limit) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 100));
  }
}

function killFrom(dir: string) {
  for (const line of psFrom(dir)) {
    const pid = Number(line.split(/\s+/)[0]);
    try {
      process.kill(pid, "SIGKILL");
    } catch {}
  }
}

afterEach(() => {
  for (const w of worlds.splice(0)) killFrom(w.root);
});

function options(w: World, extra: string[] = []) {
  return [
    "--app-dir",
    w.apps,
    "--side-dir",
    w.side,
    "--data-dir",
    w.data,
    "--run-label",
    RUN,
    "--work-label",
    WORK,
    "--launchctl",
    launchctl(w),
    "--open",
    join(tools, "open"),
    "--codesign",
    join(tools, "codesign"),
    "--verify-codesign",
    join(tools, "identity"),
    "--answer-timeout",
    "6",
    "--probe-interval",
    "0.2",
    "--quit-timeout",
    "3",
    "--stop-timeout",
    "10",
    "--min-gap",
    "0",
    ...extra,
  ];
}

const factsFile = (verdict: string, sentence: string) => {
  const path = join(tools, `facts-${verdict}.sh`);
  writeFileSync(
    path,
    `#!/bin/bash\nprintf '%s\\n' '{"verdict":"${verdict}","sentence":"${sentence}","target":{}}'\n`,
  );
  chmodSync(path, 0o755);
  return path;
};

function sh(w: World, args: string[], env: NodeJS.ProcessEnv = {}) {
  return run("bash", [script, ...args], { ...process.env, HOME: w.home, ...env });
}

/** Content hash of a tree, so "never written into" is read, not assumed. */
function treeDigest(dir: string): string {
  const out = execFileSync(
    "bash",
    ["-c", `cd "$1" && find . -type f -print0 | sort -z | xargs -0 shasum | shasum`, "_", dir],
    { encoding: "utf8" },
  );
  return out.trim();
}

const marker = (bundle: string) => readFileSync(join(bundle, "Contents/Resources/marker"), "utf8");
const bundlesIn = (apps: string) =>
  readdirSync(apps)
    .filter((n) => !n.startsWith(".") || n === ".switch")
    .sort();

function addAnswers(bundle: string) {
  writeFileSync(join(bundle, "Contents/Resources/answers"), "");
}

/** A finished run's record in the layout the script writes, one field a line. */
function recordRun(w: World, name: string, fields: Record<string, string>) {
  const dir = join(w.apps, ".switch", name);
  mkdirSync(dir, { recursive: true });
  const record = { ...fields, log: join(dir, "switch.log") };
  writeFileSync(join(dir, "result.json"), `${JSON.stringify(record, null, 2)}\n`);
  return dir;
}

function readResult(dir: string) {
  const last = join(dir, ".switch/last/result.json");
  return JSON.parse(readFileSync(last, "utf8")) as Record<string, string | boolean>;
}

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

  it("stops the window and both agents, renames both bundles, then starts v2's agents and window", async () => {
    const { w, v2 } = setup();
    const v1 = join(w.apps, "Infinitary.app");
    await ready(w, 3);
    const before = psFrom(v1).map((l) => l.split(/\s+/)[0] ?? "");
    expect(before).toHaveLength(3);

    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]);

    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(marker(join(w.apps, "Infinitary.app"))).toBe("0.8.17-fork.2");
    expect(marker(join(w.side, "Infinitary-0.8.16-fork.3.app"))).toBe("0.8.16-fork.3");
    // Both bundles stay, the replaced one in the side folder; nothing else appeared in the app folder.
    expect(bundlesIn(w.apps)).toEqual([".switch", "Infinitary.app"]);
    expect(bundlesIn(w.side)).toEqual(["Infinitary-0.8.16-fork.3.app"]);
    // Everything v1 ran is gone; v2 runs both agents and the window from Infinitary.app.
    // A window this test started itself stays a zombie until node reaps it; that is an ended process.
    for (const pid of before) {
      const state = spawnSync("ps", ["-o", "stat=", "-p", pid], { encoding: "utf8" }).stdout.trim();
      expect(state === "" || state.startsWith("Z"), `${pid} is ${state}`).toBe(true);
    }
    const log = readFileSync(join(w.apps, "Infinitary.app/Contents/MacOS/Infinitary.log"), "utf8");
    expect(log).toContain("args=run");
    expect(log).toContain("args=work run");
    expect(log.split("\n").filter((l) => l.endsWith("args=")).length).toBe(1);
    expect(readResult(w.apps)).toMatchObject({ state: "switched", windowWasOpen: true });
    expect(readResult(w.apps).savedData).toBe("no change");
    // The replaced bundle's own log shows it only ever started once, before the switch.
    const old = readFileSync(
      join(w.side, "Infinitary-0.8.16-fork.3.app/Contents/MacOS/Infinitary.log"),
      "utf8",
    );
    expect(old.split("\n").filter(Boolean)).toHaveLength(3);
  });

  it("does not reopen a window that was not open", async () => {
    const { w, v2 } = setup(false);
    await ready(w, 2);
    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]);
    expect(r.status, r.stderr).toBe(0);
    const log = readFileSync(join(w.apps, "Infinitary.app/Contents/MacOS/Infinitary.log"), "utf8");
    expect(log.split("\n").filter((l) => l.endsWith("args=")).length).toBe(0);
    expect(readResult(w.apps).windowWasOpen).toBe(false);
  });

  it("refuses inside the running app's process tree and changes nothing", async () => {
    const { w, v2 } = setup(false);
    const v1 = join(w.apps, "Infinitary.app");
    await ready(w, 2);
    const out = join(w.root, "tree.out");
    const args = [script, "switch", v2, ...options(w, [...probe, ...facts()])]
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
    expect(marker(v1)).toBe("0.8.16-fork.3");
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
    expect(readFileSync(String(result.log), "utf8")).toContain("nothing runs from");
    expect(marker(join(w.apps, "Infinitary.app"))).toBe("0.8.17-fork.2");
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
    expect(marker(join(w.apps, "Infinitary.app"))).toBe("0.8.16-fork.3");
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
    // The copy comes with everything stopped and before the rename and before v2's agents start.
    const log = readFileSync(String(readResult(w.apps).log), "utf8");
    const at = (text: string) => log.indexOf(text);
    // The plan line also says "nothing runs from"; the stop's own line starts with the prefix.
    expect(at("app-switch: nothing runs from")).toBeGreaterThan(-1);
    expect(at("copied the database")).toBeGreaterThan(at("app-switch: nothing runs from"));
    expect(at("copied the database")).toBeLessThan(at("renamed:"));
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

  it("renames nothing and starts the agents again when the copy cannot be made", async () => {
    const { w, v2 } = setup(false);
    seedData(w);
    chmodSync(join(w.data, "firstmate.db"), 0o000);
    await ready(w, 2);
    try {
      const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts("changes", "changes")])]);
      expect(r.status, r.stderr + r.stdout).toBe(1);
      expect(readResult(w.apps).state).toBe("failed");
      expect(marker(join(w.apps, "Infinitary.app"))).toBe("0.8.16-fork.3");
      expect(bundlesIn(w.side)).toEqual(["Infinitary-0.8.17-fork.2.app"]);
      const log = readFileSync(
        join(w.apps, "Infinitary.app/Contents/MacOS/Infinitary.log"),
        "utf8",
      );
      expect(log.split("\n").filter((l) => l.includes("args=run")).length).toBe(2);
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
    expect(marker(join(w.apps, "Infinitary.app"))).toBe("0.8.16-fork.3");
    const accepted = sh(w, [
      "switch",
      v2,
      "--accept-unknown-format",
      ...options(w, [...probe, ...facts("unknown", "facts unreadable")]),
    ]);
    expect(accepted.status, accepted.stderr).toBe(0);
  });

  it("stops and renames nothing when the window will not quit, leaving v1 running", async () => {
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
    expect(marker(v1)).toBe("0.8.16-fork.3");
    expect(bundlesIn(w.apps)).toEqual([".switch", "Infinitary.app"]);
    expect(bundlesIn(w.side)).toEqual(["Infinitary-0.8.17-fork.2.app"]);
    expect(readResult(w.apps).state).toBe("failed");
    // The quit comes first, so neither agent was stopped or started again.
    const starts = readFileSync(join(v1, "Contents/MacOS/Infinitary.log"), "utf8")
      .split("\n")
      .filter(Boolean);
    expect(starts).toHaveLength(3);
  });

  it("waits until nothing runs from v1 and renames nothing while a process still does", async () => {
    const w = world();
    const v2 = join(w.side, "Infinitary-0.8.17-fork.2.app");
    makeBundle(v2, "0.8.17-fork.2");
    addAnswers(v2);
    const v1 = join(w.apps, "Infinitary.app");
    // The agents ignore the stop, as a run busy with a tool call can.
    writeFileSync(join(v1, "Contents/MacOS/Infinitary.ignore-term"), "");
    startV1(w, { window: false });
    await ready(w, 2);

    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts(), "--stop-timeout", "2"])]);

    expect(r.status).toBe(1);
    expect(r.stdout).toContain("still running from");
    expect(marker(v1)).toBe("0.8.16-fork.3");
    expect(bundlesIn(w.apps)).toEqual([".switch", "Infinitary.app"]);
    expect(bundlesIn(w.side)).toEqual(["Infinitary-0.8.17-fork.2.app"]);
    expect(readResult(w.apps).state).toBe("failed");
  });

  it("refuses while a load run lives in v1, prints its pid and stops nothing", async () => {
    const { w, v2 } = setup(false);
    await ready(w, 2);
    const pid = startLoadRun(w, 30);

    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]);

    expect(r.status, r.stderr + r.stdout).toBe(2);
    expect(r.stdout + r.stderr).toContain(String(pid));
    expect(readResult(w.apps).state).toBe("refused");
    const v1 = join(w.apps, "Infinitary.app");
    expect(marker(v1)).toBe("0.8.16-fork.3");
    expect(
      readFileSync(join(v1, "Contents/MacOS/Infinitary.log"), "utf8").split("\n").filter(Boolean),
    ).toHaveLength(2);
  });

  it("--wait-idle waits for the load run to end, then switches", async () => {
    const { w, v2 } = setup(false);
    await ready(w, 2);
    startLoadRun(w, 8);

    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts(), "--wait-idle", "20"])]);

    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout).toContain("waiting up to 20s for load runs");
    expect(readResult(w.apps).state).toBe("switched");
  });

  it("refuses a second switch inside --min-gap and --force skips the gap", async () => {
    const { w, v2 } = setup(false);
    await ready(w, 2);
    mkdirSync(join(w.apps, ".switch"), { recursive: true });
    writeFileSync(join(w.apps, ".switch/last-finished"), "");

    const refused = sh(w, ["switch", v2, ...options(w, [...probe, ...facts(), "--min-gap", "2h"])]);
    expect(refused.status, refused.stderr).toBe(2);
    expect(refused.stderr).toContain("--min-gap 2h");
    expect(marker(join(w.apps, "Infinitary.app"))).toBe("0.8.16-fork.3");

    const forced = sh(w, [
      "switch",
      v2,
      ...options(w, [...probe, ...facts(), "--min-gap", "2h", "--force"]),
    ]);
    expect(forced.status, forced.stderr + forced.stdout).toBe(0);
    expect(marker(join(w.apps, "Infinitary.app"))).toBe("0.8.17-fork.2");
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
    rmAnswers(v2);
    await ready(w, 3);

    const r = sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]);

    expect(r.status, r.stderr + r.stdout).toBe(3);
    expect(marker(join(w.apps, "Infinitary.app"))).toBe("0.8.16-fork.3");
    expect(marker(v2)).toBe("0.8.17-fork.2");
    expect(bundlesIn(w.apps)).toEqual([".switch", "Infinitary.app"]);
    expect(bundlesIn(w.side)).toEqual(["Infinitary-0.8.17-fork.2.app"]);
    expect(readResult(w.apps)).toMatchObject({ state: "rolled-back", windowWasOpen: true });
    const v1log = readFileSync(
      join(w.apps, "Infinitary.app/Contents/MacOS/Infinitary.log"),
      "utf8",
    );
    expect(v1log.split("\n").filter((l) => l.includes("args=run")).length).toBe(2);
    expect(v1log.split("\n").filter((l) => l.endsWith("args=")).length).toBe(2);
    // The reverse does not itself reverse: v2's agents ran once and were stopped, not restarted.
    const v2log = readFileSync(join(v2, "Contents/MacOS/Infinitary.log"), "utf8");
    expect(v2log.split("\n").filter((l) => l.includes("args=run")).length).toBe(1);
    expect(psFrom(v2)).toEqual([]);

    // The reversed switch replaced nothing, so there is nothing for rollback to undo.
    const back = sh(w, ["rollback", ...options(w, [...probe, ...facts()])]);
    expect(back.status).toBe(1);
    expect(back.stderr).toContain("no earlier completed switch");
  });

  it("rolls back by hand with the same command, after a good switch", async () => {
    const { w, v2 } = setup();
    await ready(w, 3);
    expect(sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]).status).toBe(0);

    const back = sh(w, ["rollback", ...options(w, [...probe, ...facts()])]);

    expect(back.status, back.stderr + back.stdout).toBe(0);
    expect(marker(join(w.apps, "Infinitary.app"))).toBe("0.8.16-fork.3");
    expect(marker(join(w.side, "Infinitary-0.8.17-fork.2.app"))).toBe("0.8.17-fork.2");
    expect(readResult(w.apps)).toMatchObject({ state: "switched" });
    // The same command by name: switching to the older bundle is that rollback.
    expect(
      sh(w, [
        "switch",
        join(w.side, "Infinitary-0.8.17-fork.2.app"),
        ...options(w, [...probe, ...facts()]),
      ]).status,
    ).toBe(0);
    expect(marker(join(w.apps, "Infinitary.app"))).toBe("0.8.17-fork.2");
    expect(bundlesIn(w.apps)).toEqual([".switch", "Infinitary.app"]);
    expect(bundlesIn(w.side)).toEqual(["Infinitary-0.8.16-fork.3.app"]);
  });

  // Intent (FORK-797): the switch-back command a failed switch prints works at once, inside the
  // two-hour gap that the failed run itself started, once the processes it says to end are gone.
  it("says failed, naming the new bundle as still live, when the switch back cannot stop it, and prints a command that goes back at once", async () => {
    const { w, v2 } = setup();
    rmAnswers(v2);
    // The new bundle ignores the quit, so the reverse cannot stop it.
    writeFileSync(join(v2, "Contents/MacOS/Infinitary.ignore-term"), "");
    await ready(w, 3);

    const quick = [...probe, ...facts(), "--answer-timeout", "3", "--stop-timeout", "3"];
    const r = sh(w, ["switch", v2, ...options(w, quick)]);

    expect(r.status, r.stderr + r.stdout).toBe(1);
    const result = readResult(w.apps);
    expect(result.state).toBe("failed");
    expect(String(result.reason)).toContain("Infinitary.app is still 0.8.17-fork.2");
    expect(marker(join(w.apps, "Infinitary.app"))).toBe("0.8.17-fork.2");
    expect(marker(join(w.side, "Infinitary-0.8.16-fork.3.app"))).toBe("0.8.16-fork.3");

    // Run while these are left, the command would stop at them again, so the message names them first.
    // It never starts an agent it did not find loaded, so the message keeps the reader from unloading one.
    expect(String(result.reason)).toContain(
      "first end by process id what still runs from Infinitary.app",
    );
    expect(String(result.reason)).toContain("leave the run and work agents loaded");
    killFrom(join(w.apps, "Infinitary.app"));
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
    expect(marker(join(w.apps, "Infinitary.app"))).toBe("0.8.16-fork.3");
  });

  // Intent (FORK-793): on Dec 18 a switch from fork.10 to fork.11 ended failed with fork.11 live, and
  // rollback would have installed fork.5, the bundle the switch before it replaced.
  it("rolls back a failed switch that left v2 live to the bundle it replaced, past later runs that replaced nothing", async () => {
    const w = world("0.8.18-fork.5");
    const live = join(w.apps, "Infinitary.app");
    const fork10 = join(w.side, "Infinitary-0.8.18-fork.10.app");
    const fork11 = join(w.side, "Infinitary-0.8.18-fork.11.app");
    makeBundle(fork10, "0.8.18-fork.10");
    makeBundle(fork11, "0.8.18-fork.11");
    addAnswers(live);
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
    expect(marker(live)).toBe("0.8.18-fork.11");

    // fork.11 still cannot be stopped, so switching back by name fails before any rename.
    expect(sh(w, ["switch", fork10, ...quick]).status).toBe(1);
    expect(readResult(w.apps)).toMatchObject({ state: "failed", answered: "not tried" });
    mkdirSync(join(w.apps, ".switch/lock"));
    writeFileSync(join(w.apps, ".switch/lock/pid"), String(process.pid));
    expect(sh(w, ["switch", fork10, ...quick]).status).toBe(2);
    expect(readResult(w.apps).state).toBe("refused");
    rmSync(join(w.apps, ".switch/lock"), { recursive: true });

    killFrom(live);
    const back = sh(w, ["rollback", ...quick]);

    expect(back.status, back.stderr + back.stdout).toBe(0);
    expect(marker(live)).toBe("0.8.18-fork.10");
    expect(bundlesIn(w.side)).toEqual([
      "Infinitary-0.8.18-fork.11.app",
      "Infinitary-0.8.18-fork.5.app",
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
    "refuses to roll back past a switch cut off after its rename, as %s, until a newer switch is recorded",
    async (_name, how) => {
      const w = world("0.8.18-fork.2");
      const live = join(w.apps, "Infinitary.app");
      const fork1 = join(w.side, "Infinitary-0.8.18-fork.1.app");
      const fork2 = join(w.side, "Infinitary-0.8.18-fork.2.app");
      const fork3 = join(w.side, "Infinitary-0.8.18-fork.3.app");
      makeBundle(fork1, "0.8.18-fork.1");
      makeBundle(fork3, "0.8.18-fork.3");
      addAnswers(live);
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

      // fork.3 never answers, so the switch is still waiting for it, past its rename, when it is killed.
      spawn("bash", [script, "switch", fork3, ...how, ...rehearsal, "--answer-timeout", "50"], {
        detached: true,
        stdio: "ignore",
        env: { ...process.env, HOME: w.home },
      }).unref();
      await until(() => psFrom(live).length === 2 && marker(live) === "0.8.18-fork.3");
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
      const running = psFrom(live);
      const refused = sh(w, ["rollback", ...rehearsal]);
      expect(refused.status, refused.stdout).toBe(1);
      expect(refused.stderr).toContain(join(w.apps, ".switch", String(cutOff)));
      expect(refused.stderr).toContain("cut off before it wrote its result");
      expect(marker(live)).toBe("0.8.18-fork.3");
      expect(marker(fork1)).toBe("0.8.18-fork.1");
      expect(psFrom(live)).toEqual(running);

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
    await ready(w, 2);
    expect(sh(w, ["switch", v2, ...options(w, [...probe, ...facts()])]).status).toBe(0);
    const before = readResult(w.apps);
    expect(before.state).toBe("switched");

    // A job whose verification fails: the same flags the job gets.
    const old = join(w.side, "Infinitary-0.8.16-fork.3.app");
    writeFileSync(join(old, "Contents/FAIL_CODESIGN"), "");
    const dir = join(w.apps, ".switch/refused");
    const label = "test.infinitary.appswitch.job";
    const r = sh(w, [
      "switch",
      old,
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
    rmFile(join(old, "Contents/FAIL_CODESIGN"));

    const back = sh(w, ["rollback", ...options(w, [...probe, ...facts()])]);
    expect(back.status, back.stderr + back.stdout).toBe(0);
    expect(marker(join(w.apps, "Infinitary.app"))).toBe("0.8.16-fork.3");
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
    expect(marker(join(w.apps, "Infinitary.app"))).toBe("0.8.16-fork.3");
  });

  it("refuses when a loaded agent runs from a program outside Infinitary.app", async () => {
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
    expect(marker(join(w.apps, "Infinitary.app"))).toBe("0.8.16-fork.3");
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

/** A load run in v1, as a worker's heavy run is: it lives under the bundle and ignores the agents' stop. */
function startLoadRun(w: World, seconds: number, startsAfter = 0) {
  const file = join(w.apps, "Infinitary.app/Contents/Resources/axi-bin/infinitary-load-run");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `#!/bin/bash\nsleep ${seconds}\n`);
  chmodSync(file, 0o755);
  // A launcher outside the bundle, so nothing names the load run until it starts.
  const launcher = join(w.root, `launch-load-run-${Date.now()}.sh`);
  writeFileSync(launcher, `#!/bin/bash\nsleep ${startsAfter}\nexec "${file}"\n`);
  chmodSync(launcher, 0o755);
  const child = spawn(launcher, [], { detached: true, stdio: "ignore" });
  child.unref();
  return child.pid ?? 0;
}

function rmFile(path: string) {
  spawnSync("rm", ["-f", path]);
}

function rmAnswers(bundle: string) {
  spawnSync("rm", ["-f", join(bundle, "Contents/Resources/answers")]);
}

// Intent (FORK-765, part switch-guards): a hot fix for a live outage must not be undone by a later
// build, and a switch must not bounce the home inside the Mac's quiet hours. The hold and the kept
// fixes are two files in the .switch folder, each written by a subcommand of the script. These
// cases run the real script on stand-in bundles under a scratch home with a set clock, and a
// scratch git checkout whose commits the stand-in bundles name.

/** 2026-12-18 at a Pacific wall-clock time (PST, UTC-8), as the epoch seconds the script's --now takes. */
const pacific = (hhmmss: string) => Math.floor(Date.parse(`2026-12-18T${hhmmss}-08:00`) / 1000);
const HOLD = ["hold", "set", "01:00", "06:30", "America/Los_Angeles"];

function git(dir: string, args: string[]) {
  return execFileSync(
    "git",
    [
      "-C",
      dir,
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.com",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    { encoding: "utf8" },
  ).trim();
}

/** A scratch checkout: a <- b <- c on main, and d on a side branch off a. */
function scratchRepo(w: World) {
  const dir = join(w.root, "checkout");
  mkdirSync(dir);
  git(dir, ["init", "-q", "-b", "main"]);
  const commit = (name: string) => {
    writeFileSync(join(dir, name), name);
    git(dir, ["add", name]);
    git(dir, ["commit", "-q", "-m", name]);
    return git(dir, ["rev-parse", "HEAD"]);
  };
  const a = commit("a");
  git(dir, ["checkout", "-q", "-b", "side"]);
  const d = commit("d");
  git(dir, ["checkout", "-q", "main"]);
  const b = commit("b");
  const c = commit("c");
  return { dir, a, b, c, d };
}

describe.skipIf(!onMac)("scripts/app-switch.sh hold and kept fixes", () => {
  const probe = ["--probe", `test -e "$APP_SWITCH_LIVE/Contents/Resources/answers"`];
  const facts = () => ["--facts", factsFile("same", "no change")];

  function setup(window = false) {
    const w = world();
    const repo = scratchRepo(w);
    const v1 = join(w.apps, "Infinitary.app");
    writeFileSync(
      join(v1, "Contents/Resources/self-map.json"),
      JSON.stringify({ version: "0.8.16-fork.3", commit: repo.a }),
    );
    const bundle = (name: string, commit: string) => {
      const b = join(w.side, `Infinitary-${name}.app`);
      makeBundle(b, name, { commit });
      addAnswers(b);
      return b;
    };
    addAnswers(v1);
    startV1(w, { window });
    const base = (extra: string[] = []) => [
      ...options(w, [...probe, ...facts(), "--repo", repo.dir, ...extra]),
    ];
    return { w, repo, bundle, base };
  }
  const at = (time: string) => ["--now", String(pacific(time))];
  const live = (w: World) => marker(join(w.apps, "Infinitary.app"));

  describe("the hold", () => {
    it("writes the hold file with a subcommand, shows it, and clears it", () => {
      const { w, base } = setup();
      expect(sh(w, [...HOLD, ...base()]).status).toBe(0);
      const file = readFileSync(join(w.apps, ".switch/hold"), "utf8");
      expect(file).toContain("from=01:00");
      expect(file).toContain("to=06:30");
      expect(file).toContain("zone=America/Los_Angeles");
      const shown = sh(w, ["hold", "show", ...base()]);
      expect(shown.stdout).toContain("01:00 to 06:30 America/Los_Angeles");
      expect(sh(w, ["hold", "clear", ...base()]).status).toBe(0);
      expect(existsSync(join(w.apps, ".switch/hold"))).toBe(false);
      expect(sh(w, ["hold", "show", ...base()]).stdout).toContain("no hold");
    });

    it("refuses an hour that is not one and a time zone that does not exist", () => {
      const { w, base } = setup();
      expect(
        sh(w, ["hold", "set", "25:00", "06:30", "America/Los_Angeles", ...base()]).status,
      ).toBe(2);
      const zone = sh(w, ["hold", "set", "01:00", "06:30", "Mars/Olympus", ...base()]);
      expect(zone.status).toBe(2);
      expect(zone.stderr).toContain("Mars/Olympus");
      expect(existsSync(join(w.apps, ".switch/hold"))).toBe(false);
    });

    it("refuses a switch inside the hold and from five minutes before it, and --force never skips it", () => {
      const { w, bundle, base } = setup();
      const v2 = bundle("0.8.17-fork.2", "a".repeat(40));
      sh(w, [...HOLD, ...base()]);
      for (const time of ["00:55:00", "01:00:00", "03:30:00", "06:29:00"]) {
        const r = sh(w, ["switch", v2, "--dry-run", ...base(at(time))]);
        expect(r.status, `${time}: ${r.stderr}`).toBe(2);
        expect(r.stderr).toContain("01:00 to 06:30 America/Los_Angeles");
        expect(r.stderr).toContain("--wait-hold");
      }
      const forced = sh(w, ["switch", v2, "--dry-run", "--force", ...base(at("03:00:00"))]);
      expect(forced.status).toBe(2);
      expect(forced.stderr).toContain("hold");
      expect(live(w)).toBe("0.8.16-fork.3");
    });

    it("lets a switch start outside the hold: 00:50 and 06:30 sharp", () => {
      const { w, bundle, base } = setup();
      const v2 = bundle("0.8.17-fork.2", "a".repeat(40));
      sh(w, [...HOLD, ...base()]);
      for (const time of ["00:50:00", "06:30:00", "12:00:00"]) {
        const r = sh(w, ["switch", v2, "--dry-run", ...base(at(time))]);
        expect(r.status, `${time}: ${r.stderr}`).toBe(0);
      }
    });

    it("reads the hours in the hold's own time zone, not the Mac's", () => {
      const { w, bundle, base } = setup();
      const v2 = bundle("0.8.17-fork.2", "a".repeat(40));
      sh(w, ["hold", "set", "01:00", "06:30", "UTC", ...base()]);
      // 03:00 UTC is 19:00 in Los Angeles: inside a UTC hold, outside the Los Angeles one.
      const now = String(Math.floor(Date.parse("2026-12-18T03:00:00Z") / 1000));
      expect(sh(w, ["switch", v2, "--dry-run", ...base(["--now", now])]).status).toBe(2);
      sh(w, [...HOLD, ...base()]);
      expect(sh(w, ["switch", v2, "--dry-run", ...base(["--now", now])]).status).toBe(0);
    });

    it("refuses a rollback started by hand inside the hold", async () => {
      const { w, bundle, base } = setup();
      const v2 = bundle("0.8.17-fork.2", "a".repeat(40));
      await ready(w, 2);
      expect(sh(w, ["switch", v2, ...base(at("12:00:00"))]).status).toBe(0);
      sh(w, [...HOLD, ...base()]);
      const r = sh(w, ["rollback", ...base(at("02:00:00"))]);
      expect(r.status, r.stderr).toBe(2);
      expect(r.stderr).toContain("hold");
      expect(live(w)).toBe("0.8.17-fork.2");
    });

    it("--wait-hold waits for the hold to end and then switches", async () => {
      const { w, bundle, base } = setup();
      const v2 = bundle("0.8.17-fork.2", "a".repeat(40));
      await ready(w, 2);
      sh(w, [...HOLD, ...base()]);
      const r = sh(w, ["switch", v2, "--wait-hold", ...base(at("06:29:50"))]);
      expect(r.status, r.stderr + r.stdout).toBe(0);
      expect(r.stdout).toContain("waiting for the hold to end");
      expect(live(w)).toBe("0.8.17-fork.2");
    });

    it("the automatic return of a running switch is never held back by the hold", async () => {
      const { w, bundle, base } = setup();
      const v2 = bundle("0.8.17-fork.2", "a".repeat(40));
      rmAnswers(v2);
      await ready(w, 2);
      sh(w, [...HOLD, ...base()]);
      // The job checks the hold seconds after the start, 00:54:4x and outside it; v2 never answers, so
      // the switch back runs at 00:55:0x or later, inside the five minutes before the hold.
      const r = sh(w, ["switch", v2, ...base([...at("00:54:40"), "--answer-timeout", "20"])]);
      expect(r.status, r.stderr + r.stdout).toBe(3);
      expect(r.stdout).toContain("switching back");
      expect(readResult(w.apps).state).toBe("rolled-back");
      expect(live(w)).toBe("0.8.16-fork.3");
    });

    it("the job reads the hold again after its idle wait: a switch accepted before the hold stops nothing inside it", async () => {
      const { w, bundle, base } = setup();
      const v2 = bundle("0.8.17-fork.2", "a".repeat(40));
      await ready(w, 2);
      startLoadRun(w, 20);
      sh(w, [...HOLD, ...base()]);
      const r = sh(w, ["switch", v2, ...base([...at("00:54:45"), "--wait-idle", "40"])]);
      expect(r.status, r.stderr + r.stdout).toBe(2);
      expect(readResult(w.apps).state).toBe("refused");
      expect(readResult(w.apps).reason).toContain("hold");
      expect(live(w)).toBe("0.8.16-fork.3");
      const v1Log = readFileSync(
        join(w.apps, "Infinitary.app/Contents/MacOS/Infinitary.log"),
        "utf8",
      );
      expect(v1Log.split("\n").filter(Boolean)).toHaveLength(2);
    });

    it("--wait-hold waits for the hold first, then for load runs: one that starts during the wait is seen", async () => {
      const { w, bundle, base } = setup();
      const v2 = bundle("0.8.17-fork.2", "a".repeat(40));
      await ready(w, 2);
      sh(w, [...HOLD, ...base()]);
      // The load run starts about six seconds in, while the job waits for the hold's end, and outlives
      // the short idle wait: the job must refuse with nothing stopped, not stop the home under it.
      startLoadRun(w, 40, 6);
      const r = sh(w, [
        "switch",
        v2,
        "--wait-hold",
        ...base([...at("06:29:45"), "--wait-idle", "5"]),
      ]);
      expect(r.status, r.stderr + r.stdout).toBe(2);
      expect(readResult(w.apps).state).toBe("refused");
      expect(readResult(w.apps).reason).toContain("load-run");
      expect(live(w)).toBe("0.8.16-fork.3");
      const v1Log = readFileSync(
        join(w.apps, "Infinitary.app/Contents/MacOS/Infinitary.log"),
        "utf8",
      );
      expect(v1Log.split("\n").filter(Boolean)).toHaveLength(2);
    });

    it("--wait-hold does not spend --wait-idle on a load run before the hold has ended", async () => {
      const { w, bundle, base } = setup();
      const v2 = bundle("0.8.17-fork.2", "a".repeat(40));
      await ready(w, 2);
      sh(w, [...HOLD, ...base()]);
      startLoadRun(w, 20);
      const r = sh(w, [
        "switch",
        v2,
        "--wait-hold",
        ...base([...at("06:29:45"), "--wait-idle", "10"]),
      ]);
      expect(r.status, r.stderr + r.stdout).toBe(0);
      expect(readResult(w.apps).state).toBe("switched");
    });

    it("a switch run by hand with --foreground and refused by the hold leaves a result, so rollback still works", async () => {
      const { w, bundle, base } = setup();
      const v2 = bundle("0.8.17-fork.2", "a".repeat(40));
      const v3 = bundle("0.8.18-fork.1", "a".repeat(40));
      await ready(w, 2);
      expect(sh(w, ["switch", v2, ...base(at("12:00:00"))]).status).toBe(0);
      sh(w, [...HOLD, ...base()]);
      const refused = sh(w, ["switch", v3, "--foreground", ...base(at("03:00:00"))]);
      expect(refused.status, refused.stderr).toBe(2);
      expect(readResult(w.apps).state).toBe("refused");
      const back = sh(w, ["rollback", ...base(at("12:00:00"))]);
      expect(back.status, back.stderr + back.stdout).toBe(0);
      expect(live(w)).toBe("0.8.16-fork.3");
    });

    it("refuses hours that leave less than five minutes of the day free", () => {
      const { w, base } = setup();
      for (const hours of [
        ["00:00", "23:59"],
        ["06:30", "06:25"],
      ]) {
        const r = sh(w, ["hold", "set", ...hours, "America/Los_Angeles", ...base()]);
        expect(r.status, hours.join("-")).toBe(2);
      }
      expect(
        sh(w, ["hold", "set", "00:00", "23:54", "America/Los_Angeles", ...base()]).status,
      ).toBe(0);
      expect(existsSync(join(w.apps, ".switch/hold"))).toBe(true);
    });

    it("refuses a switch when the hold file holds hours that cannot be kept", () => {
      const { w, bundle, base } = setup();
      const v2 = bundle("0.8.17-fork.2", "a".repeat(40));
      mkdirSync(join(w.apps, ".switch"), { recursive: true });
      writeFileSync(
        join(w.apps, ".switch/hold"),
        "from=00:00\nto=23:59\nzone=America/Los_Angeles\n",
      );
      const r = sh(w, ["switch", v2, "--dry-run", ...base(at("12:00:00"))]);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain("cannot be read");
    });
  });

  describe("fixes the Mac must keep", () => {
    it("writes the fixes file with a subcommand, adds a merged commit to a name, and removes it", () => {
      const { w, repo, base } = setup();
      expect(sh(w, ["fix", "add", "run-freeze", repo.b, ...base()]).status).toBe(0);
      expect(sh(w, ["fix", "add", "run-freeze", repo.d, ...base()]).status).toBe(0);
      const listed = sh(w, ["fix", "list", ...base()]).stdout;
      expect(listed).toContain(`run-freeze: ${repo.b} ${repo.d}`);
      expect(sh(w, ["fix", "remove", "run-freeze", ...base()]).status).toBe(0);
      expect(sh(w, ["fix", "list", ...base()]).stdout).toContain("no fixes");
    });

    it("keeps a pull request number on the fix's line, replaces it, and a bundle carrying the fix still switches in with it there", () => {
      const { w, repo, bundle, base } = setup();
      expect(sh(w, ["fix", "add", "run-freeze", repo.b, "--pr", "322", ...base()]).status).toBe(0);
      expect(sh(w, ["fix", "add", "run-freeze", repo.d, ...base()]).status).toBe(0);
      expect(readFileSync(join(w.apps, ".switch/fixes"), "utf8")).toBe(
        `run-freeze: ${repo.b} pr=322 ${repo.d}\n`,
      );
      expect(sh(w, ["fix", "add", "run-freeze", repo.b, "--pr", "330", ...base()]).status).toBe(0);
      expect(readFileSync(join(w.apps, ".switch/fixes"), "utf8")).toBe(
        `run-freeze: ${repo.b} ${repo.d} pr=330\n`,
      );
      // The word is read by fixes_lacking as a commit that does not exist, which it skips.
      expect(sh(w, ["switch", bundle("0.8.17-pr", repo.c), "--dry-run", ...base()]).status).toBe(0);
      const lacking = sh(w, ["switch", bundle("0.8.17-root", repo.a), "--dry-run", ...base()]);
      expect(lacking.status).toBe(1);
      expect(lacking.stderr).toContain("lacks the fix run-freeze");
    });

    it("refuses a pull request number that is not one", () => {
      const { w, base } = setup();
      for (const pr of ["0", "x", "12a", ""]) {
        const r = sh(w, ["fix", "add", "run-freeze", "abc1234", "--pr", pr, ...base()]);
        expect(r.status, pr).toBe(2);
        expect(r.stderr).toContain("--pr needs a pull request number");
      }
      expect(existsSync(join(w.apps, ".switch/fixes"))).toBe(false);
    });

    it("refuses a name or a commit that is not one", () => {
      const { w, base } = setup();
      const refused = (args: string[]) => sh(w, ["fix", "add", ...args, ...base()]);
      expect(refused(["two words", "abc1234"]).stderr).toContain("fix add needs a name");
      expect(refused(["x", "not-a-commit"]).stderr).toContain("not a commit id");
      expect(refused(["run.1", "abc1234"]).stderr).toContain("fix add needs a name");
      for (const args of [
        ["two words", "abc1234"],
        ["x", "not-a-commit"],
        ["run.1", "abc1234"],
      ])
        expect(refused(args).status).toBe(2);
      expect(existsSync(join(w.apps, ".switch/fixes"))).toBe(false);
    });

    it("matches a fix name as a name: a dot or '.*' never reaches another fix", () => {
      const { w, base } = setup();
      sh(w, ["fix", "add", "run-1", "abc1234", ...base()]);
      sh(w, ["fix", "add", "run-2", "abc1235", ...base()]);
      expect(sh(w, ["fix", "remove", ".*", ...base()]).status).toBe(2);
      expect(sh(w, ["fix", "remove", "run.1", ...base()]).status).toBe(2);
      expect(sh(w, ["fix", "list", ...base()]).stdout).toMatch(/run-1: abc1234\n.*run-2: abc1235/s);
    });

    it("refuses a bundle whose commit descends from none of a fix's commits, and names the fix", () => {
      const { w, repo, bundle, base } = setup();
      sh(w, ["fix", "add", "run-freeze", repo.b, ...base()]);
      const lacking = bundle("0.8.17-fork.2", repo.d);
      const r = sh(w, ["switch", lacking, ...base()]);
      expect(r.status, r.stderr).toBe(1);
      expect(r.stderr).toContain("run-freeze");
      expect(live(w)).toBe("0.8.16-fork.3");
      // --force skips only the gap between switches, never a kept fix.
      expect(sh(w, ["switch", lacking, "--force", ...base()]).status).toBe(1);
    });

    it("accepts a bundle at a fix's commit or built on it, and any one commit of a fix is enough", async () => {
      const { w, repo, bundle, base } = setup();
      await ready(w, 2);
      expect(sh(w, ["fix", "add", "run-freeze", repo.b, repo.d, ...base()]).status).toBe(0);
      const lacking = sh(w, ["switch", bundle("0.8.17-root", repo.a), "--dry-run", ...base()]);
      expect(lacking.status, lacking.stderr).toBe(1);
      for (const commit of [repo.b, repo.c, repo.d]) {
        const r = sh(w, [
          "switch",
          bundle(`0.8.17-${commit.slice(0, 4)}`, commit),
          "--dry-run",
          ...base(),
        ]);
        expect(r.status, `${commit}: ${r.stderr}`).toBe(0);
      }
      const done = sh(w, ["switch", bundle("0.8.17-fork.9", repo.c), ...base()]);
      expect(done.status, done.stderr).toBe(0);
      expect(live(w)).toBe("0.8.17-fork.9");
    });

    it("ignores a fix commit the checkout has not fetched yet, and refuses when no known commit carries it", () => {
      const { w, repo, bundle, base } = setup();
      const merged = "f".repeat(40);
      sh(w, ["fix", "add", "run-freeze", repo.b, merged, ...base()]);
      expect(
        sh(w, ["switch", bundle("0.8.17-fork.2", repo.c), "--dry-run", ...base()]).status,
      ).toBe(0);
      const r = sh(w, ["switch", bundle("0.8.17-fork.3", repo.d), "--dry-run", ...base()]);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("run-freeze");
    });

    it("refuses a bundle whose commit the checkout does not know, or that names none", () => {
      const { w, repo, bundle, base } = setup();
      sh(w, ["fix", "add", "run-freeze", repo.b, ...base()]);
      const unknown = sh(w, ["switch", bundle("0.8.17-fork.2", "e".repeat(40)), ...base()]);
      expect(unknown.status).toBe(1);
      expect(unknown.stderr).toContain("does not know");
      const none = join(w.side, "Infinitary-0.8.17-fork.3.app");
      makeBundle(none, "0.8.17-fork.3");
      rmFile(join(none, "Contents/Resources/self-map.json"));
      const r = sh(w, ["switch", none, ...base()]);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("commit");
    });

    it("with no fix kept, any bundle may switch, whatever its commit", () => {
      const { w, repo, bundle, base } = setup();
      const v2 = bundle("0.8.17-fork.2", "e".repeat(40));
      sh(w, ["fix", "add", "run-freeze", repo.b, ...base()]);
      expect(sh(w, ["switch", v2, "--dry-run", ...base()]).status).toBe(1);
      expect(sh(w, ["fix", "remove", "run-freeze", ...base()]).status).toBe(0);
      expect(sh(w, ["switch", v2, "--dry-run", ...base()]).status).toBe(0);
    });

    it("rollback is exempt and says which fix goes away", async () => {
      const { w, repo, bundle, base } = setup();
      await ready(w, 2);
      sh(w, ["fix", "add", "run-freeze", repo.b, ...base()]);
      expect(sh(w, ["switch", bundle("0.8.17-fork.2", repo.c), ...base()]).status).toBe(0);
      const r = sh(w, ["rollback", ...base()]);
      expect(r.status, r.stderr + r.stdout).toBe(0);
      expect(r.stdout).toMatch(/run-freeze.*goes away/);
      expect(live(w)).toBe("0.8.16-fork.3");
    });
  });
});

// Intent (FORK-658): --repo through a linked folder skipped the signing and saved-data checks,
// because each helper ran its main only when its own real path equalled the path it was started by.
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
