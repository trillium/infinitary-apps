import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { scratchDir } from "./helpers/scratchDirs.ts";

// Intent (the fleet upgrade): scripts/fleet-upgrade.sh brings every Mac that runs the fork build
// to the newest fork version, or one named by short name, tailnet name or IP. Each Mac builds the
// target commit itself and installs it through app-switch.sh install then switch, so the old
// bundle stays. It never asks, skips a machine already on the target, reports a failed or
// unreachable one and goes on. These cases run it on stand-ins only: a tailscale that prints a
// fixed status, an ssh that runs the worker on a scratch home, a build command that writes a
// bundle without compiling or signing anything, and an app-switch that renames folders. No real
// machine, bundle, agent or keychain is reached; the signing stand-ins and a scratch
// INFINITARY_LOCAL_CODESIGN_DIR are named anyway so a stray call could not leave the scratch.

vi.setConfig({ testTimeout: 60_000 });

const script = resolve("scripts/fleet-upgrade.sh");
const onMac = process.platform === "darwin";
const describeMac = onMac ? describe : describe.skip;

const FAKE_SSH = `#!/bin/bash
# An ssh for rehearsal: the host is looked up in hosts/, its home is a scratch folder.
ROOT="$(dirname "$0")"
while [[ $# -gt 0 ]]; do
  case "$1" in
    -o) shift 2 ;;
    *) host="$1"; shift; cmd="$*"; break ;;
  esac
done
echo "$host :: \${cmd##*--worker }" >>"$ROOT/ssh.log"
home="$(cat "$ROOT/hosts/$host" 2>/dev/null)" || { echo "ssh: connect to host $host port 22: Operation timed out" >&2; exit 255; }
exec env HOME="$home" FLEET_UPGRADE_GO="$(cat "$ROOT/go/$host")" FLEET_UPGRADE_LAUNCHCTL="$ROOT/launchctl" bash -c "$cmd"
`;

// launchd on a rehearsal Mac: it starts the run job from the program a case wrote down in that
// Mac's home, and holds no job where none did. Never the real launchd of the Mac the tests run on.
const FAKE_LAUNCHCTL = `#!/bin/bash
[[ "$1" == print && "$2" == */com.getinfinitary.infinitary.run && -f "$HOME/launchd-run-program" ]] || exit 113
printf '\\tprogram = %s\\n' "$(cat "$HOME/launchd-run-program")"
`;

const FAKE_TAILSCALE = `#!/bin/bash
cat "$(dirname "$0")/status.json"
`;

// Writes the bundle a build would leave, naming the version and commit it was asked for.
const FAKE_BUILD = `#!/bin/bash
set -e
echo "version=$INFINITARY_RELEASE_VERSION core=$INFINITARY_FLEET_CORE head=$(git rev-parse HEAD) cwd=$PWD" >>"$HOME/build.log"
b="dist/mac-universal/Infinitary.app/Contents/Resources"
mkdir -p "$b"
printf '{"version":"%s","commit":"%s"}' "$INFINITARY_RELEASE_VERSION" "$(git rev-parse HEAD)" >"$b/self-map.json"
`;

// What app-switch.sh install and switch do to the folders, without agents or launchd: each build
// keeps its own folder, and a switch leaves a link to the one it made live.
const FAKE_APP_SWITCH = `#!/bin/bash
cmd="$1"; shift
work="$HOME/Library/Application Support/infinitary/work"
echo "$cmd $*" >>"$HOME/app-switch.log"
version() { plutil -extract version raw -o - "$1/Contents/Resources/self-map.json"; }
case "$cmd" in
  install)
    dest="$work/app-side/Infinitary-$(version "$1").app"
    mkdir -p "$work/app-side"
    cp -R "$1" "$dest"
    echo "app-switch: installed $dest; nothing in $work/app was written"
    ;;
  switch)
    if [[ -f "$HOME/refuse-switch" ]]; then echo "app-switch: $(cat "$HOME/refuse-switch")"; exit 2; fi
    mkdir -p "$work/app/.switch"
    ln -sfn "$1" "$work/app/.switch/live"
    echo "app-switch: result: switched - v2 answered"
    ;;
esac
`;

type Machine = {
  name: string;
  ip: string;
  home: string;
  /** Not the machine that runs the script. */
  peer?: boolean;
  live?: { version: string; commit: string };
  go?: boolean;
  checkout?: string;
  online?: boolean;
  reachable?: boolean;
  os?: string;
  userId?: number;
};

type World = {
  root: string;
  tools: string;
  origin: string;
  commitA: string;
  commitC: string;
  machines: Machine[];
  env: NodeJS.ProcessEnv;
};

const gitEnv = {
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.test",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.test",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
};

function git(cwd: string, ...args: string[]) {
  return execFileSync("git", ["-c", "commit.gpgsign=false", ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...gitEnv },
  }).trim();
}

function script0(path: string, body: string) {
  writeFileSync(path, body);
  chmodSync(path, 0o755);
}

const appFolder = (m: Machine) => join(m.home, "Library/Application Support/infinitary/work/app");
const sideFolder = (m: Machine) =>
  join(m.home, "Library/Application Support/infinitary/work/app-side");

function selfMap(path: string, version: string, commit: string) {
  mkdirSync(join(path, "Contents/Resources"), { recursive: true });
  writeFileSync(
    join(path, "Contents/Resources/self-map.json"),
    JSON.stringify({ version, commit }),
  );
}

/** The version of the build a Mac runs: the one a switch's link names, else Infinitary.app. */
function liveVersion(m: Machine) {
  const link = join(appFolder(m), ".switch/live");
  const live = existsSync(link) ? realpathSync(link) : join(appFolder(m), "Infinitary.app");
  return JSON.parse(readFileSync(join(live, "Contents/Resources/self-map.json"), "utf8"))
    .version as string;
}

function world(specs: Omit<Machine, "home">[]): World {
  const root = realpathSync(scratchDir("fleet-upgrade-"));
  const tools = join(root, "tools");
  mkdirSync(join(tools, "hosts"), { recursive: true });
  mkdirSync(join(tools, "go"), { recursive: true });
  script0(join(tools, "ssh"), FAKE_SSH);
  script0(join(tools, "launchctl"), FAKE_LAUNCHCTL);
  script0(join(tools, "tailscale"), FAKE_TAILSCALE);
  script0(join(tools, "build.sh"), FAKE_BUILD);
  script0(join(tools, "app-switch.sh"), FAKE_APP_SWITCH);

  // The fork's remote: the fleet's older commit, then the target commit.
  const origin = join(root, "origin");
  mkdirSync(origin);
  git(origin, "init", "-q", "-b", "main");
  writeFileSync(join(origin, "file"), "a\n");
  git(origin, "add", ".");
  git(origin, "commit", "-q", "-m", "fork.5");
  const commitA = git(origin, "rev-parse", "HEAD");
  const clones: Record<string, string> = {};
  const older = join(root, "clone-older");
  git(root, "clone", "-q", origin, older);
  clones.older = older;
  writeFileSync(join(origin, "file"), "c\n");
  git(origin, "commit", "-q", "-am", "the 2:30 PM build");
  const commitC = git(origin, "rev-parse", "HEAD");
  const newer = join(root, "clone-newer");
  git(root, "clone", "-q", origin, newer);
  clones.newer = newer;

  const machines: Machine[] = specs.map((spec) => {
    const home = join(root, `home-${spec.name}`);
    mkdirSync(home, { recursive: true });
    const m: Machine = { ...spec, home };
    mkdirSync(appFolder(m), { recursive: true });
    if (m.live) selfMap(join(appFolder(m), "Infinitary.app"), m.live.version, m.live.commit);
    const from =
      m.checkout === "older" ? clones.older : m.checkout === "newer" ? clones.newer : undefined;
    // Each machine gets its own clone of its own state, at the default place.
    if (from) git(root, "clone", "-q", from, join(home, "infinitary-apps"));
    if (from) git(join(home, "infinitary-apps"), "remote", "set-url", "origin", origin);
    if (m.peer) {
      if (m.reachable !== false) writeFileSync(join(tools, "hosts", m.ip), home);
      writeFileSync(join(tools, "go", m.ip), m.go === false ? "none" : "/usr/bin/true");
    }
    return m;
  });

  const peer = (m: Machine) => ({
    HostName: m.name,
    DNSName: `${m.name}.tail1234.ts.net.`,
    TailscaleIPs: [m.ip, `fd7a:115c:a1e0::${m.ip.split(".")[3]}`],
    OS: m.os ?? "macOS",
    Online: m.online ?? true,
    UserID: m.userId ?? 1,
  });
  const self = machines.find((m) => !m.peer);
  if (!self) throw new Error("a world needs one machine that runs the script");
  writeFileSync(
    join(tools, "status.json"),
    JSON.stringify({
      Self: { ...peer(self), Online: true },
      Peer: Object.fromEntries(
        machines.filter((m) => m.peer).map((m) => [`nodekey:${m.name}`, peer(m)]),
      ),
    }),
  );

  const sec = resolve("tests/fixtures/local-codesign/security.sh");
  const cs = resolve("tests/fixtures/local-codesign/codesign.sh");
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: self.home,
    TMPDIR: root,
    FLEET_UPGRADE_GO: "/usr/bin/true",
    FLEET_UPGRADE_LAUNCHCTL: join(tools, "launchctl"),
    INFINITARY_SECURITY_BIN: sec,
    INFINITARY_CODESIGN_BIN: cs,
    INFINITARY_LOCAL_CODESIGN_DIR: join(root, "codesign"),
    ...gitEnv,
  };
  return { root, tools, origin, commitA, commitC, machines, env };
}

function fleet(w: World, args: string[], env: NodeJS.ProcessEnv = {}) {
  // Standard input is closed: a prompt anywhere would end the run, not wait for an answer.
  const r = spawnSync(
    "bash",
    [
      script,
      ...args,
      "--ssh",
      join(w.tools, "ssh"),
      "--tailscale",
      join(w.tools, "tailscale"),
      "--build-cmd",
      `bash ${join(w.tools, "build.sh")}`,
      "--stamp-cmd",
      "printf stampS",
      "--app-switch",
      join(w.tools, "app-switch.sh"),
      "--log-dir",
      join(w.root, "logs"),
    ],
    {
      encoding: "utf8",
      env: { ...w.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 45_000,
      killSignal: "SIGKILL",
    },
  );
  if (r.error) throw r.error;
  return r;
}

function at(w: World, name: string): Machine {
  const m = w.machines.find((machine) => machine.name === name);
  if (!m) throw new Error(`no machine ${name}`);
  return m;
}

const lines = (text: string) => text.split("\n").filter(Boolean);
const sshCommands = (w: World) =>
  existsSync(join(w.tools, "ssh.log")) ? lines(readFileSync(join(w.tools, "ssh.log"), "utf8")) : [];
const read = (path: string) => readFileSync(path, "utf8");

const studio = (over: Partial<Machine> = {}): Omit<Machine, "home"> => ({
  name: "studio",
  ip: "100.0.0.1",
  checkout: "newer",
  live: { version: "0.8.18+20261218.1430", commit: "" },
  ...over,
});
const macbook = (over: Partial<Machine> = {}): Omit<Machine, "home"> => ({
  name: "macbook",
  ip: "100.0.0.2",
  peer: true,
  checkout: "older",
  live: { version: "0.8.18-fork.5", commit: "" },
  ...over,
});

/** The fleet's usual shape: this Mac (and the target commit) on the build of 2:30 PM, a laptop on fork.5. */
function usual(extra: Omit<Machine, "home">[] = [], macbookOver: Partial<Machine> = {}) {
  const w = world([studio(), macbook(macbookOver), ...extra]);
  for (const m of w.machines) {
    if (m.live)
      selfMap(
        join(appFolder(m), "Infinitary.app"),
        m.live.version,
        m.name === "macbook" ? w.commitA : w.commitC,
      );
  }
  return w;
}

describeMac("scripts/fleet-upgrade.sh", () => {
  it("reads and prints what it would do on each Mac, and writes nothing", () => {
    const w = usual();
    const r = fleet(w, ["--all", "--dry-run"]);
    expect(r.status, r.stderr).toBe(0);
    const out = lines(r.stdout);
    expect(out).toHaveLength(2);
    expect(out[0]).toBe(
      "studio: 0.8.18+20261218.1430 -> 0.8.18+20261218.1430: already on 0.8.18+20261218.1430",
    );
    expect(out[1]).toMatch(
      /^macbook: 0\.8\.18-fork\.5 -> 0\.8\.18\+20261218\.1430: dry run: would build /,
    );
    expect(out[1]).toContain(w.commitC.slice(0, 12));
    // Only probes crossed ssh; nothing was built, installed, fetched or switched.
    expect(sshCommands(w).every((l) => (l.split(" :: ")[1] ?? "").startsWith("probe "))).toBe(true);
    const mac = at(w, "macbook");
    expect(liveVersion(mac)).toBe("0.8.18-fork.5");
    expect(existsSync(join(mac.home, "infinitary-builds"))).toBe(false);
    expect(existsSync(join(mac.home, "app-switch.log"))).toBe(false);
    expect(existsSync(sideFolder(mac))).toBe(false);
  });

  it("upgrades a Mac whose checkout lacks the commit, keeping the old bundle, and says before and after", () => {
    const w = usual();
    const r = fleet(w, ["--all"]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const out = lines(r.stdout);
    expect(out).toEqual([
      "studio: 0.8.18+20261218.1430 -> 0.8.18+20261218.1430: already on 0.8.18+20261218.1430",
      expect.stringMatching(
        /^macbook: 0\.8\.18-fork\.5 -> 0\.8\.18\+20261218\.1430: switched \(installed as Infinitary-0\.8\.18\+20261218\.1430\.app and switched; the old bundle is kept\)$/,
      ),
    ]);
    const mac = at(w, "macbook");
    expect(liveVersion(mac)).toBe("0.8.18+20261218.1430");
    // Each build is in the folder it began in: the old one in the app folder, the new one beside.
    expect(readdirSync(sideFolder(mac)).sort()).toEqual(["Infinitary-0.8.18+20261218.1430.app"]);
    expect(
      JSON.parse(read(join(appFolder(mac), "Infinitary.app/Contents/Resources/self-map.json")))
        .version,
    ).toBe("0.8.18-fork.5");
    expect(read(join(mac.home, "app-switch.log"))).toContain("switch ");
    // It was built from the target commit, fetched into the checkout that lacked it, in a worktree.
    const tree = join(mac.home, "infinitary-builds/0.8.18+20261218.1430/src");
    expect(git(tree, "rev-parse", "HEAD")).toBe(w.commitC);
    expect(read(join(mac.home, "build.log"))).toContain(
      `version=0.8.18+20261218.1430 core=0.8.18 head=${w.commitC} cwd=${join(mac.home, "infinitary-builds/0.8.18+20261218.1430/src")}`,
    );
    // install, then switch to what install named, with that build's own scripts and checkout.
    const switchLog = lines(read(join(mac.home, "app-switch.log")));
    expect(switchLog).toHaveLength(2);
    expect(switchLog[0]).toBe(`install ${tree}/dist/mac-universal/Infinitary.app --repo ${tree}`);
    expect(switchLog[1]).toBe(
      `switch ${sideFolder(mac)}/Infinitary-0.8.18+20261218.1430.app --repo ${tree}`,
    );
  });

  // Intent (the hot swap plan's part "Switch builds by folder, never by rename"): a Mac's build is
  // the one its jobs start from. The app's own update of a computer that runs work writes the job's
  // file without the switch, so launchd's answer comes before the folder the switch's link names.
  it("takes the build launchd starts the run job from as a Mac's build, before the switch's link", () => {
    const w = usual();
    const mac = at(w, "macbook");
    // A switch once pointed the jobs at an older build beside; the app has since started them from
    // a copy of the 2:30 PM build in the app folder.
    const linked = join(sideFolder(mac), "Infinitary-0.8.18-fork.4.app");
    selfMap(linked, "0.8.18-fork.4", w.commitA);
    mkdirSync(join(appFolder(mac), ".switch"), { recursive: true });
    symlinkSync(linked, join(appFolder(mac), ".switch/live"));
    expect(lines(fleet(w, ["--all", "--dry-run"]).stdout)[1]).toMatch(
      /^macbook: 0\.8\.18-fork\.4 -> 0\.8\.18\+20261218\.1430: dry run: would build /,
    );

    const inAppFolder = join(appFolder(mac), "Infinitary.app");
    selfMap(inAppFolder, "0.8.18+20261218.1430", w.commitC);
    writeFileSync(
      join(mac.home, "launchd-run-program"),
      join(inAppFolder, "Contents/MacOS/Infinitary"),
    );
    expect(lines(fleet(w, ["--all", "--dry-run"]).stdout)[1]).toBe(
      "macbook: 0.8.18+20261218.1430 -> 0.8.18+20261218.1430: already on 0.8.18+20261218.1430",
    );
  });

  it("finds a machine by short name, tailnet name or IP, and rejects an unknown one", () => {
    const w = usual();
    for (const name of [
      "macbook",
      "MacBook",
      "macbook.tail1234.ts.net",
      "macbook.tail1234.ts.net.",
      "100.0.0.2",
    ]) {
      const r = fleet(w, [name, "--dry-run"]);
      expect(r.status, `${name}: ${r.stderr}`).toBe(0);
      expect(lines(r.stdout)).toHaveLength(1);
      expect(r.stdout).toMatch(/^macbook: 0\.8\.18-fork\.5 -> 0\.8\.18\+20261218\.1430: dry run/);
    }
    const unknown = fleet(w, ["nowhere", "--dry-run"]);
    expect(unknown.status).toBe(2);
    expect(unknown.stderr).toContain("no machine called 'nowhere'");
    const both = fleet(w, ["--all", "macbook"]);
    expect(both.status).toBe(2);
    expect(fleet(w, []).status).toBe(2);
  });

  it("takes the newest fork build of the fleet, counting 11 above 5 and a core above its fork counter", () => {
    const w = world([
      studio({ live: { version: "0.8.18-fork.5", commit: "" } }),
      macbook({ live: { version: "0.8.18-fork.11", commit: "" } }),
      {
        name: "mini0",
        ip: "100.0.0.3",
        peer: true,
        live: { version: "0.8.17-fork.30", commit: "" },
      },
    ]);
    selfMap(join(appFolder(at(w, "studio")), "Infinitary.app"), "0.8.18-fork.5", w.commitA);
    selfMap(join(appFolder(at(w, "macbook")), "Infinitary.app"), "0.8.18-fork.11", w.commitC);
    selfMap(join(appFolder(at(w, "mini0")), "Infinitary.app"), "0.8.17-fork.30", w.commitA);
    const r = fleet(w, ["--all", "--dry-run"]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("studio: 0.8.18-fork.5 -> 0.8.18-fork.11: dry run");
    expect(r.stdout).toContain("macbook: 0.8.18-fork.11 -> 0.8.18-fork.11: already on");
    expect(r.stdout).toContain("mini0: 0.8.17-fork.30 -> 0.8.18-fork.11: dry run");
  });

  it("takes the latest built of the fleet, and any build named by its time above one counted before", () => {
    const mini0 = (version: string) => ({
      name: "mini0",
      ip: "100.0.0.3",
      peer: true,
      live: { version, commit: "" },
    });
    for (const [older, newest] of [
      ["0.8.18+20261218.0930", "0.8.18+20261218.1430"],
      ["0.8.18+20261218.2359", "0.8.18+20270101.0000"],
      ["0.8.18+20261218.1430", "0.8.19+20261218.0930"],
      ["0.8.18+20261218.1430", "0.8.19-fork.1"],
    ] as const) {
      const w = world([
        studio({ live: { version: "0.8.18-fork.30", commit: "" } }),
        macbook({ live: { version: newest, commit: "" } }),
        mini0(older),
      ]);
      selfMap(join(appFolder(at(w, "studio")), "Infinitary.app"), "0.8.18-fork.30", w.commitA);
      selfMap(join(appFolder(at(w, "macbook")), "Infinitary.app"), newest, w.commitC);
      selfMap(join(appFolder(at(w, "mini0")), "Infinitary.app"), older, w.commitA);
      const r = fleet(w, ["--all", "--dry-run"]);
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toContain(`studio: 0.8.18-fork.30 -> ${newest}: dry run`);
      expect(r.stdout).toContain(`macbook: ${newest} -> ${newest}: already on`);
      expect(r.stdout).toContain(`mini0: ${older} -> ${newest}: dry run`);
    }
  });

  it("names the target with --version, as a version or as a commit", () => {
    const w = usual();
    const byVersion = fleet(w, ["macbook", "--version", "0.8.18-fork.5", "--dry-run"]);
    expect(byVersion.stdout).toContain(
      "macbook: 0.8.18-fork.5 -> 0.8.18-fork.5: already on 0.8.18-fork.5",
    );
    const byCommit = fleet(w, ["macbook", "--version", w.commitC.slice(0, 10), "--dry-run"]);
    expect(byCommit.status, byCommit.stderr).toBe(0);
    expect(byCommit.stdout).toContain("macbook: 0.8.18-fork.5 -> 0.8.18+20261218.1430: dry run");
    // A version nobody holds has no commit to build; a bare commit nobody holds has no version.
    const noCommit = fleet(w, ["macbook", "--version", "0.8.18+20261218.1815", "--dry-run"]);
    expect(noCommit.status).toBe(2);
    expect(noCommit.stderr).toContain("no machine holds a build of 0.8.18+20261218.1815");
    const noVersion = fleet(w, ["macbook", "--version", "abcdef0123", "--dry-run"]);
    expect(noVersion.status).toBe(2);
    expect(noVersion.stderr).toContain("add --as");
    const as = fleet(w, [
      "macbook",
      "--version",
      "d".repeat(40),
      "--as",
      "0.8.18+20261218.1815",
      "--dry-run",
    ]);
    expect(as.status, as.stderr).toBe(0);
    expect(as.stdout).toContain("macbook: 0.8.18-fork.5 -> 0.8.18+20261218.1815: dry run");
    // A commit a machine already holds names its own version, and --as cannot say otherwise.
    const held = fleet(w, ["macbook", "--version", w.commitC, "--dry-run"]);
    expect(held.stdout).toContain("-> 0.8.18+20261218.1430: dry run");
    const clash = fleet(w, [
      "macbook",
      "--version",
      w.commitC,
      "--as",
      "0.8.18+20261218.1815",
      "--dry-run",
    ]);
    expect(clash.status).toBe(2);
    expect(clash.stderr).toContain("contradicts");
  });

  it("reports a Mac it cannot reach, one that refuses and one without the commit, and goes on with the rest", () => {
    const w = usual([
      {
        name: "mini0",
        ip: "100.0.0.3",
        peer: true,
        checkout: "older",
        live: { version: "0.8.18-fork.5", commit: "" },
      },
      {
        name: "mini1",
        ip: "100.0.0.4",
        peer: true,
        checkout: "older",
        live: { version: "0.8.18-fork.5", commit: "" },
      },
      { name: "ultra", ip: "100.0.0.5", peer: true, reachable: false },
      // Not this user's, not a Mac, and not online: none is part of the fleet or is probed.
      { name: "guest", ip: "100.0.0.6", peer: true, userId: 2 },
      { name: "lnx", ip: "100.0.0.7", peer: true, os: "linux" },
      { name: "sleepy", ip: "100.0.0.8", peer: true, online: false },
    ]);
    // mini0's own switch refuses; mini1's checkout cannot get the commit (the remote lacks it).
    writeFileSync(
      join(at(w, "mini0").home, "refuse-switch"),
      "switch refused: the last switch was under two hours ago (--force)",
    );
    execFileSync("git", [
      "-C",
      `${at(w, "mini1").home}/infinitary-apps`,
      "remote",
      "set-url",
      "origin",
      join(w.root, "no-such-remote"),
    ]);
    const r = fleet(w, ["--all"]);
    expect(r.status).toBe(1);
    const out = lines(r.stdout);
    expect(out).toEqual([
      "studio: 0.8.18+20261218.1430 -> 0.8.18+20261218.1430: already on 0.8.18+20261218.1430",
      expect.stringMatching(/^macbook: 0\.8\.18-fork\.5 -> 0\.8\.18\+20261218\.1430: switched/),
      expect.stringMatching(
        /^mini0: 0\.8\.18-fork\.5 -> 0\.8\.18-fork\.5: refused: switch refused: .*under two hours ago.*\(.*mini0\.log\)$/,
      ),
      expect.stringMatching(
        new RegExp(
          `^mini1: 0\\.8\\.18-fork\\.5 -> 0\\.8\\.18-fork\\.5: failed: commit ${w.commitC.slice(0, 12)} is not in .* even after fetching origin \\(the fork's remote lacks it: push it there\\)`,
        ),
      ),
      "ultra: - -> -: unreachable, skipped (ssh: connect to host 100.0.0.5 port 22: Operation timed out)",
      "sleepy: - -> -: unreachable, skipped (offline in tailscale)",
    ]);
    // The ones that could be upgraded were: macbook is on the 2:30 PM build, mini0 stayed.
    expect(liveVersion(at(w, "macbook"))).toBe("0.8.18+20261218.1430");
    expect(liveVersion(at(w, "mini0"))).toBe("0.8.18-fork.5");
    expect(r.stdout).not.toContain("guest");
    expect(r.stdout).not.toContain("lnx");
    expect(
      sshCommands(w).some((l) => l.startsWith("100.0.0.6 ") || l.startsWith("100.0.0.7 ")),
    ).toBe(false);
    // A named machine that cannot be reached is a failure of that request.
    const named = fleet(w, ["ultra"]);
    expect(named.status).toBe(1);
    expect(named.stdout).toMatch(/^ultra: - -> -: unreachable \(ssh: connect to host/);
  });

  it("switches to the copy a refused run already installed, without building again", () => {
    const w = usual();
    const mac = at(w, "macbook");
    writeFileSync(join(mac.home, "refuse-switch"), "switch refused: within the gap");
    const first = fleet(w, ["macbook"]);
    expect(first.status).toBe(1);
    expect(first.stdout).toContain("refused");
    expect(read(join(mac.home, "build.log")).split("\n").filter(Boolean)).toHaveLength(1);
    expect(existsSync(join(sideFolder(mac), "Infinitary-0.8.18+20261218.1430.app"))).toBe(true);
    execFileSync("rm", [join(mac.home, "refuse-switch")]);
    const second = fleet(w, ["macbook"]);
    expect(second.status, second.stdout + second.stderr).toBe(0);
    expect(second.stdout).toMatch(
      /^macbook: 0\.8\.18-fork\.5 -> 0\.8\.18\+20261218\.1430: switched/,
    );
    expect(read(join(mac.home, "build.log")).split("\n").filter(Boolean)).toHaveLength(1);
    expect(liveVersion(mac)).toBe("0.8.18+20261218.1430");
    // The first run's own install is the only one: the second went straight to the switch.
    expect(
      lines(read(join(mac.home, "app-switch.log"))).filter((l) => l.startsWith("install")),
    ).toHaveLength(1);
  });

  it("gives a Mac without Go a Tailscale helper built where Go is, matched by its source hash", () => {
    const w = usual([], { go: false });
    const studioMac = at(w, "studio");
    const vendor = join(studioMac.home, "infinitary-apps/vendor/tailscale");
    for (const arch of ["darwin-arm64", "darwin-x64"]) {
      mkdirSync(join(vendor, arch), { recursive: true });
      writeFileSync(join(vendor, arch, "infinitary-tailscale"), "helper");
      chmodSync(join(vendor, arch, "infinitary-tailscale"), 0o755);
      writeFileSync(join(vendor, arch, ".infinitary-source"), "stampS\n");
    }
    const r = fleet(w, ["macbook"]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/^macbook: 0\.8\.18-fork\.5 -> 0\.8\.18\+20261218\.1430: switched/);
    const tree = join(at(w, "macbook").home, "infinitary-builds/0.8.18+20261218.1430/src");
    expect(read(join(tree, "vendor/tailscale/darwin-arm64/infinitary-tailscale"))).toBe("helper");
    expect(read(join(tree, "vendor/tailscale/darwin-x64/.infinitary-source")).trim()).toBe(
      "stampS",
    );
    expect(r.stderr).toContain("no Go here, copying the Tailscale helper built on studio");
  });

  it("says plainly when a Mac has no Go and no machine holds a matching helper", () => {
    const w = usual([], { go: false });
    const r = fleet(w, ["macbook"]);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(
      /^macbook: 0\.8\.18-fork\.5 -> 0\.8\.18-fork\.5: no Go toolchain here and no machine holds a built Tailscale helper/,
    );
    expect(liveVersion(at(w, "macbook"))).toBe("0.8.18-fork.5");
    expect(existsSync(join(at(w, "macbook").home, "build.log"))).toBe(false);
  });

  it("sends the worker over ssh with no terminal and no prompt", () => {
    const w = usual();
    fleet(w, ["--all"]);
    const sent = sshCommands(w);
    expect(sent.length).toBeGreaterThan(1);
    expect(sent.every((l) => l.startsWith("100.0.0.2 :: "))).toBe(true);
    const source = readFileSync(script, "utf8");
    // Running the script is the consent: it asks nothing, and it never calls the keychain itself.
    expect(source).not.toMatch(/\bread\s+(-\w+\s+)*-p\b/);
    expect(source).not.toMatch(/\bsecurity\s+(unlock|find|import|create|add|delete)/);
    // The only removals are its own temporary folder's files; no bundle, checkout or log is ever deleted.
    for (const removal of source.match(/\brm\s[^\n]*/g) ?? []) expect(removal).toContain("$WORK");
    expect(source).toMatch(/app-switch\.sh"? install|APP_SWITCH" install/);
    expect(source).toMatch(/APP_SWITCH" switch/);
  });
});
