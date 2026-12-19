import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { RUN_SETTINGS_EXIT, RUN_WORDS } from "../src/main/runCommand.ts";
import { readRunSettings } from "../src/main/runSettings.ts";
import { scratchDir } from "./helpers/scratchDirs.ts";

// Intent (FORK-288): scripts/setup-remote.sh reports only true results. It keeps a run
// settings file only when one exists, and when start-at-boot fails it stops with exit 1
// instead of printing Done with exit 0. On one Mac a run printed "keeping the run settings
// file" with no file there, from a check that read only ssh's exit status; the app refused
// to start with it, and the run still ended "Done: ... installed and running" with exit 0.
// These cases run the script on this Mac as its own target, through a stand-in ssh, with a
// stand-in app bundle: never another computer, the real app or its data.

const script = resolve("scripts/setup-remote.sh");
const onMac = process.platform === "darwin";

// Runs the remote command in a zsh on this Mac, its words joined with spaces into one command
// line, as sshd runs it in the login shell.
// SSH_STANDIN_STATUS=zero makes every call's exit status read 0. SSH_STANDIN_SILENT
// answers nothing, with exit 0, for a remote script that matches the pattern.
// SSH_STANDIN_CALLS names a file that gets one line per call: the remote command's first
// word, then each -o value as ssh received it, tab-separated.
const STANDIN_SSH = `#!/bin/bash
options=()
while [ $# -gt 0 ]; do
  case "$1" in
    -o) options+=("$2"); shift 2 ;;
    --) shift; break ;;
    -*) shift ;;
    *) break ;;
  esac
done
shift
if [ -n "\${SSH_STANDIN_CALLS:-}" ]; then
  { printf '%s' "\${1%% *}"; printf '\\t%s' "\${options[@]}"; printf '\\n'; } >>"$SSH_STANDIN_CALLS"
fi
cmd="$*"
if [ -n "\${SSH_STANDIN_SILENT:-}" ]; then
  b64="$(printf '%s' "$cmd" | sed -n 's/.*printf %s \\([A-Za-z0-9+/=]*\\) |.*/\\1/p')"
  if [ -n "$b64" ] && printf '%s' "$b64" | base64 --decode 2>/dev/null | grep -Eq "$SSH_STANDIN_SILENT"; then exit 0; fi
fi
PATH="$SSH_STANDIN_PATH" /bin/zsh -f -c "$cmd"
status=$?
[ "\${SSH_STANDIN_STATUS:-}" = zero ] && exit 0
exit $status
`;

const STANDIN_OPEN = `#!/bin/bash
nohup "$1/Contents/MacOS/Infinitary" >/dev/null 2>&1 </dev/null &
`;

// The app's executable. start-at-boot logs its arguments and answers with
// Contents/start-at-boot when the test wrote one (its exit code, then the words the app
// prints), or else starts the app, which stays up until it is stopped so a process check finds it.
const STANDIN_APP = `#!/bin/bash
contents="$(cd "$(dirname "$0")/.." && pwd -P)"
if [ "\${1:-}" = start-at-boot ]; then
  echo "$*" >>"$contents/start-at-boot.log"
  if [ -f "$contents/start-at-boot" ]; then
    tail -n +2 "$contents/start-at-boot" >&2
    exit "$(head -1 "$contents/start-at-boot")"
  fi
  nohup "$0" >/dev/null 2>&1 </dev/null &
  exit 0
fi
trap 'kill "$child" 2>/dev/null; exit 0' TERM
sleep 30 &
child=$!
wait "$child"
`;

const INFO_PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>Infinitary</string>
<key>CFBundleIdentifier</key><string>test.setup-remote.stand-in</string>
<key>CFBundleShortVersionString</key><string>0.0.1</string>
</dict></plist>
`;

// pgrep and pkill as macOS's own answer when they cannot reach the sysmond daemon, which they ask
// for the process list instead of reading the kernel as ps does: these words, then exit 3.
const NO_PROCESS_LIST = `#!/bin/bash
echo "sysmon request failed with error: sysmond service not found" >&2
echo "\${0##*/}: Cannot get process list" >&2
exit 3
`;

let tools = "";
let noProcessList = "";

beforeAll(() => {
  if (!onMac) return;
  tools = scratchDir("setup-remote-tools-");
  for (const [name, body] of [
    ["ssh", STANDIN_SSH],
    ["open", STANDIN_OPEN],
  ] as const) {
    writeFileSync(join(tools, name), body);
    chmodSync(join(tools, name), 0o755);
  }
  noProcessList = scratchDir("setup-remote-no-process-list-");
  for (const name of ["pgrep", "pkill"]) {
    writeFileSync(join(noProcessList, name), NO_PROCESS_LIST);
    chmodSync(join(noProcessList, name), 0o755);
  }
});

/** The PATH the stand-in ssh gives the target's shell, with any folders a case puts first. */
const targetPath = (...first: string[]) =>
  [...first, tools, "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(":");

type Target = { root: string; build: string; apps: string; conf: string; settings: string };
const targets: Target[] = [];

/** A scratch target with an empty config folder and a stand-in build to send. */
function target(confName = "conf"): Target {
  // As the script names it: the target resolves its config folder with pwd -P.
  const root = realpathSync(scratchDir("setup-remote-"));
  const build = join(root, "build", "Infinitary.app");
  mkdirSync(join(build, "Contents", "MacOS"), { recursive: true });
  mkdirSync(join(build, "Contents", "Resources"), { recursive: true });
  writeFileSync(join(build, "Contents", "Info.plist"), INFO_PLIST);
  writeFileSync(join(build, "Contents", "Resources", "app.asar"), "stand-in");
  writeFileSync(join(build, "Contents", "MacOS", "Infinitary"), STANDIN_APP);
  chmodSync(join(build, "Contents", "MacOS", "Infinitary"), 0o755);
  mkdirSync(join(root, "apps"));
  mkdirSync(join(root, confName));
  const t = {
    root,
    build,
    apps: join(root, "apps"),
    conf: join(root, confName),
    settings: join(root, confName, "run-settings.json"),
  };
  targets.push(t);
  return t;
}

/** Makes the stand-in's start-at-boot answer as the real app does for the settings file as it is now. */
function startAtBootAnswersAsTheApp(t: Target) {
  const reading = readRunSettings(t.settings);
  if (reading.ok) return;
  const words = RUN_WORDS.settings(reading.file, reading.reason);
  writeFileSync(
    join(t.build, "Contents", "start-at-boot"),
    [RUN_SETTINGS_EXIT, ...words, ""].join("\n"),
  );
  return words;
}

/** Runs the script against t; a configDir of null leaves --config-dir out, so the target's home picks the folder. */
function setUp(
  t: Target,
  env: NodeJS.ProcessEnv,
  configDir: string | null = t.conf,
  options: string[] = [],
) {
  return spawnSync(
    "bash",
    [
      script,
      "--app",
      t.build,
      "--apps-dir",
      t.apps,
      ...(configDir === null ? [] : ["--config-dir", configDir]),
      ...options,
      "target",
    ],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${tools}:${process.env.PATH ?? "/usr/bin:/bin"}`,
        SSH_STANDIN_PATH: targetPath(),
        ...env,
      },
    },
  );
}

const installed = (t: Target, file: string) => join(t.apps, "Infinitary.app", "Contents", file);
const startAtBootRuns = (t: Target) =>
  existsSync(installed(t, "start-at-boot.log"))
    ? readFileSync(installed(t, "start-at-boot.log"), "utf8")
    : "";

/**
 * Puts an older stand-in build where the script installs and starts it detached, as open does, so
 * a copy runs there before the script starts. Returns the copy's pid.
 */
function runningCopy(t: Target): number {
  const bundle = join(t.apps, "Infinitary.app");
  cpSync(t.build, bundle, { recursive: true });
  writeFileSync(join(bundle, "Contents", "Resources", "app.asar"), "an older stand-in");
  const started = spawnSync(
    "bash",
    [
      "-c",
      'nohup "$0" >/dev/null 2>&1 </dev/null & echo $!',
      join(bundle, "Contents", "MacOS", "Infinitary"),
    ],
    { encoding: "utf8" },
  );
  return Number(started.stdout.trim());
}

/**
 * Whether the copy started from the installed bundle as pid is still alive. ps shows the command
 * line it started with, which keeps naming Infinitary.app after the bundle moves to
 * Infinitary.app.bak, and a pid reused by another program names something else.
 */
const runsFromInstalled = (t: Target, pid: number) =>
  spawnSync("ps", ["-o", "command=", "-p", String(pid)], { encoding: "utf8" }).stdout.includes(
    `${join(t.apps, "Infinitary.app", "Contents", "MacOS")}/`,
  );

/** Stops each stand-in app a run started; its own stop ends its sleep too. */
afterEach(() => {
  const ps = spawnSync("ps", ["-axo", "pid=,command="], { encoding: "utf8" }).stdout.split("\n");
  for (const t of targets.splice(0)) {
    for (const line of ps.filter((l) => l.includes(`${t.apps}/`))) {
      try {
        process.kill(Number(line.trim().split(/\s+/)[0]), "SIGTERM");
      } catch {}
    }
  }
});

describe.skipIf(!onMac).each([
  ["ssh's own exit status", {}],
  ["an exit status that always reads 0", { SSH_STANDIN_STATUS: "zero" }],
])("over a transport with %s", (_, transport) => {
  it("keeps no run settings file that is not there, and opens the app", () => {
    const t = target();
    startAtBootAnswersAsTheApp(t);

    const run = setUp(t, transport);

    expect(run.stdout).toContain(
      "no --tokens given and no earlier run settings file; no pool is set up",
    );
    expect(run.stdout).not.toContain("keeping the run settings file");
    expect(startAtBootRuns(t)).toBe("");
    expect(run.stdout).toContain("opened the app");
    expect(run.stdout).toContain("Done: Infinitary 0.0.1 is installed and running on target.");
    expect(run.status).toBe(0);
  });

  it("keeps the run settings file that is there and starts the app with it", () => {
    const t = target();
    writeFileSync(t.settings, `${JSON.stringify({ path: ["/usr/bin", "/bin"] })}\n`);
    expect(startAtBootAnswersAsTheApp(t)).toBeUndefined();

    const run = setUp(t, transport);

    expect(run.stdout).toContain(
      "no --tokens given; keeping the run settings file already on target",
    );
    expect(startAtBootRuns(t)).toBe(`start-at-boot --settings ${t.settings}\n`);
    expect(run.stdout).toContain("Done: Infinitary 0.0.1 is installed and running on target.");
    expect(run.status).toBe(0);
  });

  it("stops with exit 1 and the app's words when start-at-boot refuses the file", () => {
    const t = target();
    // A pool with no "path": the app refuses it, as it refused a missing file on that Mac.
    writeFileSync(t.settings, `${JSON.stringify({ claudeTokenPool: { tokens: [] } })}\n`);
    const words = startAtBootAnswersAsTheApp(t);
    expect(words).toBeDefined();

    const run = setUp(t, transport);

    expect(startAtBootRuns(t)).toBe(`start-at-boot --settings ${t.settings}\n`);
    for (const line of words ?? []) expect(run.stdout).toContain(`   app: ${line}\n`);
    expect(run.stderr).toContain(
      `start-at-boot failed on target with exit ${RUN_SETTINGS_EXIT}, so the app was not started`,
    );
    expect(run.stdout).not.toContain("Done");
    expect(run.status).toBe(1);
  });
});

describe.skipIf(!onMac)("a check that gets no answer", () => {
  it("is a refusal, never a run settings file kept", () => {
    const t = target();

    const run = setUp(t, { SSH_STANDIN_SILENT: "run-settings\\.json" });

    expect(run.stdout).not.toContain("keeping the run settings file");
    expect(run.stderr).toContain(
      `cannot tell whether target has a run settings file at ${t.settings}: no answer`,
    );
    expect(startAtBootRuns(t)).toBe("");
    expect(run.status).toBe(1);
  });
});

// Intent (FORK-301): the build is copied to a config folder whose path holds a space, named by
// --config-dir or under the target's home, as every other step already quotes that path. Before,
// such a run stopped at step 3 with rsync's "server receiver mode requires two argument": macOS's
// rsync handed the folder to the target's shell unquoted.
describe.skipIf(!onMac)("a config folder whose path holds a space", () => {
  it("copies the build into a --config-dir whose path holds a space", () => {
    const t = target("set up folder");

    const run = setUp(t, {});

    expect(run.stdout).toContain(`config folder on target: ${t.conf}\n   copied\n`);
    expect(readFileSync(installed(t, "Info.plist"), "utf8")).toBe(INFO_PLIST);
    expect(run.status).toBe(0);
  });

  it("copies the build into the default config folder of a home whose path holds a space", () => {
    const t = target();
    const home = join(t.root, "home folder");
    mkdirSync(home);

    const run = setUp(t, { HOME: home }, null);

    expect(run.stdout).toContain(
      `config folder on target: ${join(home, ".infinitary-setup")}\n   copied\n`,
    );
    expect(readFileSync(installed(t, "Info.plist"), "utf8")).toBe(INFO_PLIST);
    expect(run.status).toBe(0);
  });
});

// Intent (FORK-311): an --ssh-option value holding a space, such as IdentityFile="/path/key
// folder/id", reaches the copy's ssh whole, as it already reached step 1's and every other call's.
// Before, rsync got its ssh command as one string and dropped the value's quotes when it split it
// into words, so ssh split the value at the space and stopped the copy with "keyword identityfile
// extra arguments at end of line".
describe.skipIf(!onMac)("an --ssh-option whose value holds a space", () => {
  it("reaches every ssh call whole, the copy's included", () => {
    const t = target();
    const calls = join(t.root, "ssh-calls");
    const option = `IdentityFile="${join(t.root, "key folder", "id")}"`;

    const run = setUp(t, { SSH_STANDIN_CALLS: calls }, t.conf, ["--ssh-option", option]);

    const received = readFileSync(calls, "utf8")
      .trimEnd()
      .split("\n")
      .map((line) => line.split("\t"));
    expect(received.map(([command]) => command)).toContain("rsync");
    for (const [, ...options] of received) expect(options).toContain(option);
    expect(run.stdout).toContain(`config folder on target: ${t.conf}\n   copied\n`);
    expect(readFileSync(installed(t, "Info.plist"), "utf8")).toBe(INFO_PLIST);
    expect(run.status).toBe(0);
  });
});

// Intent (FORK-335): an --ssh-option ConnectTimeout replaces the script's own 10 seconds, as the
// usage text's own example, ConnectTimeout=30, says, while BatchMode=no leaves BatchMode on. ssh
// keeps the first value it gets for each option; before, the script's own came first, so ssh gave
// up after 10 seconds whatever was passed. A ServerAliveInterval replaces the script's 15 seconds
// the same way.
describe.skipIf(!onMac)("--ssh-option values for options the script sets itself", () => {
  it("replace its timeouts on every call and leave BatchMode on", () => {
    const t = target();
    const calls = join(t.root, "ssh-calls");
    const passed = ["ConnectTimeout=30", "ServerAliveInterval=60", "BatchMode=no"];

    const run = setUp(
      t,
      { SSH_STANDIN_CALLS: calls },
      t.conf,
      passed.flatMap((option) => ["--ssh-option", option]),
    );

    const received = readFileSync(calls, "utf8")
      .trimEnd()
      .split("\n")
      .map((line) => line.split("\t"));
    expect(received.map(([command]) => command)).toContain("rsync");
    for (const [, ...options] of received) {
      // ssh's own reading of the options a call got, with no ssh settings file (-F /dev/null).
      const resolved = spawnSync(
        "/usr/bin/ssh",
        ["-G", "-F", "/dev/null", ...options.flatMap((option) => ["-o", option]), "target"],
        { encoding: "utf8" },
      ).stdout;
      expect(resolved).toMatch(/^connecttimeout 30$/m);
      expect(resolved).toMatch(/^serveraliveinterval 60$/m);
      expect(resolved).toMatch(/^batchmode yes$/m);
    }
    expect(run.status).toBe(0);
  });
});

// Intent (FORK-849): the script reads the target's processes where pgrep cannot. macOS's pgrep and
// pkill ask the sysmond daemon for the process list; a shell in launchd's system domain, such as one
// a launchd daemon started, cannot reach it, and they say "Cannot get process list" and exit 3. On a
// Mac whose test runs started there, every case above that reaches step 8 ended "its process is not
// running yet" with exit 3 although the app ran, and the running-copy check before the install would
// have found no copy running and installed over one.
describe.skipIf(!onMac)("a target whose pgrep and pkill cannot get the process list", () => {
  const blind = () => ({ SSH_STANDIN_PATH: targetPath(noProcessList) });

  it("finds the app it opened and ends Done", () => {
    const t = target();

    const run = setUp(t, blind());

    expect(run.stdout).toContain("opened the app");
    expect(run.stdout).toContain("Done: Infinitary 0.0.1 is installed and running on target.");
    expect(run.status).toBe(0);
  });

  it("refuses to replace a copy that is running", () => {
    const t = target();
    const copy = runningCopy(t);

    const run = setUp(t, blind());

    expect(run.stderr).toContain("a copy is running there; quit it or pass --quit-running");
    expect(run.status).toBe(1);
    expect(existsSync(join(t.apps, "Infinitary.app.bak"))).toBe(false);
    expect(runsFromInstalled(t, copy)).toBe(true);
  });

  it("quits a running copy with --quit-running before replacing it", () => {
    const t = target();
    const copy = runningCopy(t);

    const run = setUp(t, blind(), t.conf, ["--quit-running"]);

    expect(run.stdout).toContain("quit the running copy first");
    expect(runsFromInstalled(t, copy)).toBe(false);
    expect(readFileSync(installed(t, "Resources/app.asar"), "utf8")).toBe("stand-in");
    expect(run.stdout).toContain("Done: Infinitary 0.0.1 is installed and running on target.");
    expect(run.status).toBe(0);
  });
});

// Intent (FORK-288, FORK-849): step 8 reports an app whose process is not there as not running.
// The check never counts its own shell, whose script names the app's folder, as the app.
// Its budget is sized to step 8's fixed wait, ten checks two seconds apart, not to load.
describe.skipIf(!onMac)("an app whose process has not started", { timeout: 30_000 }, () => {
  it("is installed but not running, with exit 3", () => {
    const t = target();
    writeFileSync(t.settings, `${JSON.stringify({ path: ["/usr/bin", "/bin"] })}\n`);
    // start-at-boot succeeds and starts nothing yet, as on a Mac where nobody is logged in.
    writeFileSync(join(t.build, "Contents", "start-at-boot"), "0\n");

    const run = setUp(t, {});

    expect(startAtBootRuns(t)).toBe(`start-at-boot --settings ${t.settings}\n`);
    expect(run.stderr).toContain("Installed 0.0.1 on target, but its process is not running yet.");
    expect(run.stdout).not.toContain("Done");
    expect(run.status).toBe(3);
  });
});
