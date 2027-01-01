import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeAll, expect } from "vitest";
import { scratchDir } from "./scratchDirs.ts";

/**
 * A Mac for scripts/app-switch.sh to switch, which no case can take for the real one: stand-in
 * bundles (a tiny compiled program as the app's executables), a stand-in launchctl and open, and
 * a scratch HOME.
 */
export const appSwitchScript = resolve("scripts/app-switch.sh");
export const onMac = process.platform === "darwin";

const STUB_C = `
#include <stdio.h>
#include <stdlib.h>
#include <signal.h>
#include <unistd.h>
#include <string.h>
static char helper[4096];
/* As Electron starts a helper: by the path of the bundle this program itself runs from. */
static void start_helper(int s) { (void)s; if (fork() == 0) { execl(helper, helper, (char *)0); _exit(127); } }
int main(int c, char **v) {
  char p[4096];
  snprintf(p, sizeof p, "%s.log", v[0]);
  FILE *f = fopen(p, "a");
  if (f) { fprintf(f, "start pid=%d args=", getpid()); for (int i = 1; i < c; i++) fprintf(f, "%s ", v[i]); fprintf(f, "\\n"); fclose(f); }
  const char *kept = getenv("STUB_ENV");
  if (kept) { snprintf(p, sizeof p, "%s.env", v[0]); f = fopen(p, "a"); if (f) { fprintf(f, "%s\\n", kept); fclose(f); } }
  // Asked to rehearse, a stand-in build answers as the script beside it says; with none, it never ends.
  snprintf(p, sizeof p, "%s.rehearse", v[0]);
  for (int i = 1; i + 1 < c; i++)
    if (strcmp(v[i], "--fork-rehearse-data") == 0 && access(p, X_OK) == 0) { execl("/bin/bash", "bash", p, v[i + 1], (char *)0); return 127; }
  snprintf(p, sizeof p, "%s.ignore-term", v[0]);
  if (access(p, F_OK) == 0) signal(SIGTERM, SIG_IGN);
  const char *bundle = strstr(v[0], ".app/Contents/");
  if (bundle) {
    snprintf(helper, sizeof helper, "%.*s.app/Contents/Frameworks/Infinitary Helper.app/Contents/MacOS/Infinitary Helper", (int)(bundle - v[0]), v[0]);
    signal(SIGUSR1, start_helper);
  }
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
# What launchd was asked, in order, with the program a load found in the job's file.
asked() { echo "$*" >>"$S/asked.log"; }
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
    asked "bootout $label"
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
    for k in PATH HOME STUB_CHILD STUB_ENV; do e="$(get "$plist" "EnvironmentVariables.$k")"; [[ -z "$e" ]] || envs+=("$k=$e"); done
    echo "$plist" >"$S/$label.plist"
    asked "bootstrap $label \${args[0]}"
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

/** Where the stand-ins are, once `appSwitchStandIns` has made them. */
export let tools = "";
export let stub = "";

/** Makes the stand-ins before a file's cases and ends every program a case left running. */
export function appSwitchStandIns() {
  beforeAll(makeStandIns);
  afterEach(() => {
    for (const w of worlds.splice(0)) killFrom(w.root);
  });
}

function makeStandIns() {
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
}

export type World = { root: string; apps: string; side: string; data: string; home: string };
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
  /**
   * Makes the bundle one built with the data rehearsal: it carries the mode's source file, and its
   * program answers `status --fork-rehearse-data <copy>` by running this script on the copy.
   * An empty script is a build whose rehearsal never ends.
   */
  rehearsal?: string;
};

/** A complete stand-in bundle: Info.plist, main executable, Electron Framework, four helpers. */
export function makeBundle(path: string, version: string, options: BundleOptions = {}) {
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
  if (options.rehearsal !== undefined) {
    mkdirSync(join(path, "Contents/Resources/self-source/src/main"), { recursive: true });
    writeFileSync(join(path, "Contents/Resources/self-source/src/main/fork_rehearseData.ts"), "");
    if (options.rehearsal) {
      writeFileSync(join(path, "Contents/MacOS/Infinitary.rehearse"), options.rehearsal);
      chmodSync(join(path, "Contents/MacOS/Infinitary.rehearse"), 0o755);
    }
  }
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
    // The first helper is a program that can start, so a case can see which folder one comes from.
    if (name === "Infinitary Helper") copyFileSync(stub, join(helper, "Contents/MacOS", name));
    else writeFileSync(join(helper, "Contents/MacOS", name), "helper");
    chmodSync(join(helper, "Contents/MacOS", name), 0o755);
  }
}

/** `finished` is a concurrent case's own end; without it the world ends with the file's next case end. */
export function world(v1Version = "0.8.16-fork.3", finished?: (end: () => void) => unknown): World {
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
  if (finished) finished(() => killFrom(w.root));
  else worlds.push(w);
  return w;
}

export const RUN = "test.infinitary.appswitch.run";
export const WORK = "test.infinitary.appswitch.work";

export const programOf = (bundle: string) => join(bundle, "Contents/MacOS/Infinitary");

/** A job's file as the app writes one: the program first, then its words, and an environment key. */
export function jobFile(file: string, label: string, bundle: string, args: readonly string[]) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(
    file,
    `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>Label</key><string>${label}</string><key>RunAtLoad</key><true/><key>ProgramArguments</key><array><string>${programOf(bundle)}</string>${args.map((a) => `<string>${a}</string>`).join("")}</array><key>EnvironmentVariables</key><dict><key>INFINITARY_RUN_AGENT</key><string>${label}</string><key>STUB_ENV</key><string>kept for ${label}</string></dict><key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict></dict></plist>`,
  );
  return file;
}

export function plistFor(w: World, label: string, args: string[]) {
  return jobFile(join(w.root, `${label}.plist`), label, join(w.apps, "Infinitary.app"), args);
}

/** A property list as plain data, however it is laid out on disk. */
export function plistData(file: string) {
  return JSON.parse(
    execFileSync("plutil", ["-convert", "json", "-o", "-", file], { encoding: "utf8" }),
  );
}

/** The folder of the build launchd starts a job from, read back from the stand-in launchd. */
export function jobBundle(w: World, label = RUN): string {
  const out = run(launchctl(w), ["print", `gui/501/${label}`]).stdout;
  return (/program = (.*)/.exec(out)?.[1] ?? "").replace(/\/Contents\/MacOS\/Infinitary$/, "");
}

/** What launchd was asked since the world began, one call a line. */
export const askedOf = (w: World) =>
  readFileSync(join(w.root, "bin/state/asked.log"), "utf8").split("\n").filter(Boolean);

export function alive(pid: number) {
  const state = spawnSync("ps", ["-o", "stat=", "-p", String(pid)], { encoding: "utf8" }).stdout;
  return state.trim() !== "" && !state.trim().startsWith("Z");
}

/** A program file as a run that follows its installed program reads it: device, inode and time. */
export function programIdentity(path: string) {
  const stat = statSync(path);
  return `${stat.dev}:${stat.ino}:${stat.mtimeMs}`;
}

export const launchctl = (w: World) => join(w.root, "bin/launchctl");

/**
 * Vitest's own limit cannot interrupt a synchronous child: without one here, a stuck script holds
 * this worker, and every file queued behind it, until the whole job's limit.
 */
export function run(command: string, args: string[], env?: NodeJS.ProcessEnv) {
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
export function startV1(w: World, options: { window?: boolean } = {}) {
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

export function psFrom(dir: string): string[] {
  // A busy Mac's list passes Node's 1 MiB default, which cuts it short and hides the newest programs.
  const list = spawnSync("ps", ["-axo", "pid=,command="], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (list.error) throw list.error;
  const out = list.stdout.split("\n");
  return out.map((l) => l.trim()).filter((l) => l.includes(`${dir}/`) && !l.includes("ps -axo"));
}

/** Waits until v1's stand-ins have each written their start line, so a later digest is steady. */
export async function ready(w: World, starts: number) {
  const log = join(w.apps, "Infinitary.app/Contents/MacOS/Infinitary.log");
  await until(
    () => existsSync(log) && readFileSync(log, "utf8").split("\n").filter(Boolean).length >= starts,
  );
}

export async function until(check: () => boolean, ms = 20_000) {
  const limit = Date.now() + ms;
  while (!check()) {
    if (Date.now() > limit) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 100));
  }
}

export function killFrom(dir: string) {
  for (const line of psFrom(dir)) {
    const pid = Number(line.split(/\s+/)[0]);
    try {
      process.kill(pid, "SIGKILL");
    } catch {}
  }
}

export function options(w: World, extra: string[] = []) {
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

export const factsFile = (verdict: string, sentence: string) => {
  const path = join(tools, `facts-${verdict}.sh`);
  writeFileSync(
    path,
    `#!/bin/bash\nprintf '%s\\n' '{"verdict":"${verdict}","sentence":"${sentence}","target":{}}'\n`,
  );
  chmodSync(path, 0o755);
  return path;
};

export function sh(w: World, args: string[], env: NodeJS.ProcessEnv = {}) {
  return run("bash", [appSwitchScript, ...args], { ...process.env, HOME: w.home, ...env });
}

/** Content hash of a tree, so "never written into" is read, not assumed. */
export function treeDigest(dir: string): string {
  const out = execFileSync(
    "bash",
    ["-c", `cd "$1" && find . -type f -print0 | sort -z | xargs -0 shasum | shasum`, "_", dir],
    { encoding: "utf8" },
  );
  return out.trim();
}

export const marker = (bundle: string) =>
  readFileSync(join(bundle, "Contents/Resources/marker"), "utf8");
export const bundlesIn = (apps: string) =>
  readdirSync(apps)
    .filter((n) => !n.startsWith(".") || n === ".switch")
    .sort();

export function addAnswers(bundle: string) {
  writeFileSync(join(bundle, "Contents/Resources/answers"), "");
}

/** A finished run's record in the layout the script writes, one field a line. */
export function recordRun(w: World, name: string, fields: Record<string, string>) {
  const dir = join(w.apps, ".switch", name);
  mkdirSync(dir, { recursive: true });
  const record = { ...fields, log: join(dir, "switch.log") };
  writeFileSync(join(dir, "result.json"), `${JSON.stringify(record, null, 2)}\n`);
  return dir;
}

export function readResult(dir: string) {
  const last = join(dir, ".switch/last/result.json");
  return JSON.parse(readFileSync(last, "utf8")) as Record<string, string | boolean>;
}

/** A load run in v1, as a worker's heavy run is: it lives under the bundle and ignores the agents' stop. */
export function startLoadRun(w: World, seconds: number, startsAfter = 0) {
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

/**
 * A load run's supervisor in v1: the bundle's own native program, started by its path there as the
 * app starts one, so its command line begins inside the bundle.
 */
export function startSupervisor(w: World) {
  const file = join(
    w.apps,
    "Infinitary.app/Contents/Resources/load-bin/infinitary-load-supervisor",
  );
  mkdirSync(dirname(file), { recursive: true });
  copyFileSync(stub, file);
  chmodSync(file, 0o755);
  const child = spawn(file, ["infinitary-load-run", "1a9a98be"], {
    detached: true,
    stdio: "ignore",
  });
  child.unref();
  return child.pid ?? 0;
}

/** Electron's crash reporter as a build's app starts it; `stubborn` ignores the polite stop. */
export function startCrashReporter(w: World, bundle: string, stubborn = false) {
  const file = join(
    bundle,
    "Contents/Frameworks/Electron Framework.framework/Helpers/chrome_crashpad_handler",
  );
  mkdirSync(dirname(file), { recursive: true });
  copyFileSync(stub, file);
  chmodSync(file, 0o755);
  if (stubborn) writeFileSync(`${file}.ignore-term`, "");
  const child = spawn(
    file,
    [
      "--no-rate-limit",
      "--monitor-self-annotation=ptype=crashpad-handler",
      `--database=${join(w.data, "Crashpad")}`,
      "--handshake-fd=22",
    ],
    { detached: true, stdio: "ignore" },
  );
  child.unref();
  return child.pid ?? 0;
}

const quoted = (words: string[]) => words.map((x) => `'${x.replaceAll("'", `'\\''`)}'`).join(" ");

/**
 * Git commands of a build's own git, each the child of the one before it, in a group of their own as
 * the app's cleanup is. `bin` is how the app starts git, `git-core` how git starts another.
 */
export function startGits(bundle: string, gits: ["bin" | "git-core", ...string[]][]) {
  const commands = gits.map(([from, ...args]) => {
    const file = join(
      bundle,
      "Contents/Resources/git/darwin-arm64",
      from === "bin" ? "bin/git" : "libexec/git-core/git",
    );
    mkdirSync(dirname(file), { recursive: true });
    if (!existsSync(file)) copyFileSync(stub, file);
    chmodSync(file, 0o755);
    return [file, ...args];
  });
  const line = commands.reduceRight(
    (child, command) =>
      `exec env ${child ? quoted([`STUB_CHILD=${child}`]) : "-u STUB_CHILD"} ${quoted(command)}`,
    "",
  );
  spawn("/bin/sh", ["-c", line], { detached: true, stdio: "ignore" }).unref();
}

export function rmFile(path: string) {
  spawnSync("rm", ["-f", path]);
}

export function rmAnswers(bundle: string) {
  spawnSync("rm", ["-f", join(bundle, "Contents/Resources/answers")]);
}
