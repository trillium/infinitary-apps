/**
 * Rebuilds the fork's iPhone alpha after a merge to main and puts it on the paired iPhone with no click
 * (docs/ios.md, "The alpha rebuilds itself after a merge"). Plain Node, no install: the background job runs this file
 * from its own checkout, before anything is installed there. The checkout gains node_modules only for the generators
 * that write the phone's files.
 *
 *   node scripts/phone-alpha.ts tick [--now]            one look at main: build when one is due, then install
 *   node scripts/phone-alpha.ts install <build>         puts one of the kept builds back on the phone
 *   node scripts/phone-alpha.ts install-agent --device <id> [--wrap "<command>"]
 *                                                       starts the background job on this Mac
 *   node scripts/phone-alpha.ts remove-agent            stops it; the app on the phone and the builds stay
 *
 * Every command takes --root <folder> and --label <launchd label>, and install-agent takes --script <file>, so a
 * rehearsal can stand beside the real job.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, truncateSync, writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { dropLocalKeychainFromSearchList, localCodesignPaths, parseKeychainSearchList, securityBin } from "./local-codesign.mjs";

const MINUTE = 60_000;
/** The fork owner's bound: at most one build an hour, counted from start to start, failed builds included. */
export const BUILD_EVERY_MS = 60 * MINUTE;
/** A build waits this long after the newest merge, so merges that land together share it, */
export const SETTLE_MS = 10 * MINUTE;
/** but never longer than this after the first merge it would carry. */
export const SETTLE_MOST_MS = 30 * MINUTE;
/** A main that does not build is tried again hourly this many times, then left until the phone app changes again. */
export const BUILD_TRIES = 3;
const LOOK_EVERY_SECONDS = 300;
/** A Swift package download can hang for good (docs/ios.md), so no build may hold the lock forever. */
const BUILD_LIMIT_MS = 120 * MINUTE;
const KEPT_BUILDS = 3;
/** Over a year of looks. launchd opens the log to append, so emptying it in place is safe while the job writes. */
const LOG_MOST_BYTES = 10 * 1024 ** 2;

const REPO = "https://github.com/trillium/infinitary-apps.git";
const APP_ID = "com.trillium.infinitary";
const LABEL = "com.trillium.infinitary.phone-alpha";
/** launchd gives a job no shell profile; Homebrew holds Node and Go, Xcode's tools are the system's. */
const AGENT_PATH = "/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin";
/** The Mac's Infinitary app folder, whose .switch says what the fork's own scripts put in use (docs/rebuild.md). */
const APP_FOLDER = join(homedir(), "Library/Application Support/infinitary/work/app");
const LIBTAILSCALE_SCRIPT = "scripts/build-phone-tailscale.sh";
const BUNDLE_CHECK_SCRIPT = "scripts/phone-bundle-loads.ts";
const MESSAGES_SCRIPT = "scripts/generate-messages.ts";
const PHONE_FILES_SCRIPT = "scripts/phone-files.ts";

/**
 * The alpha without the place it shares with the stable build. That place is an App Group, which the provisioning
 * profile must name. Adding it takes an Apple account signed in to Xcode or an App Store Connect key, and the Mac that
 * runs this has neither.
 * These sit in the -xcconfig file because that file beats settings on xcodebuild's command line.
 */
const ALONE = "INF_SHARED_GROUP =\nINF_ENTITLEMENTS = Infinitary.entitlements\n";

/**
 * What the built app is made from, with this script and the bundle check, so a repair to either makes a build due. A
 * merge to an input missing here is never built; a missing exclusion only costs a needless build.
 */
const APP_PATHS = [
  "ios/Infinitary",
  LIBTAILSCALE_SCRIPT,
  BUNDLE_CHECK_SCRIPT,
  "scripts/phone-alpha.ts",
  ":(exclude)ios/Infinitary/InfinitaryTests",
  ":(exclude)ios/Infinitary/InfinitaryUITests",
  ":(exclude)ios/Infinitary/InfinitaryKit/Tests",
];

export type Merge = { commit: string; at: number };
type State = {
  /** The newest commit a good build was made from, and the digest of the phone files written for it. */
  built?: { commit: string; build: string; files?: string };
  /** The newest commit of main whose phone files a look wrote, so each commit is written once; no digest when they could not be written. */
  looked?: { commit: string; files: string };
  /** A good build the phone does not have yet. */
  waiting?: { commit: string; build: string };
  installed?: { commit: string; build: string; at: string };
  lastStart?: string;
  failed?: { commit: string; times: number; why: string };
};

const short = (commit: string) => commit.slice(0, 9);
const clock = (at: number) => new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const two = (value: number) => String(value).padStart(2, "0");
const day = (at: Date) => `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
const say = (words: string) => console.log(`${new Date().toISOString()} ${words}`);

/** Whether to build now, from the phone-app merges no build carries yet, newest first. */
export function decide(
  { merges, lastStart, failed, now }: { merges: readonly Merge[]; lastStart?: number; failed?: State["failed"]; now: number },
): { build: boolean; why: string } {
  const newest = merges[0];
  const oldest = merges.at(-1);
  if (!newest || !oldest) return { build: false, why: "Nothing changed in the phone app since the last build." };
  const waiting = `${merges.length} phone app ${merges.length === 1 ? "merge waits" : "merges wait"}`;
  if (failed?.commit === newest.commit && failed.times >= BUILD_TRIES)
    return { build: false, why: `${short(newest.commit)} failed to build ${failed.times} times; waiting for the next phone app merge. ${failed.why}` };
  const hourEnds = (lastStart ?? 0) + BUILD_EVERY_MS;
  if (now < hourEnds) return { build: false, why: `${waiting} until ${clock(hourEnds)}, an hour after the last build started.` };
  const settled = Math.min(newest.at + SETTLE_MS, oldest.at + SETTLE_MOST_MS);
  if (now < settled) return { build: false, why: `${waiting} until ${clock(settled)} for merges to settle.` };
  return { build: true, why: `${waiting} for a build.` };
}

/** Replaces the file in one step, so a reader never finds half of it. */
function writeRecord(file: string, record: object): void {
  writeFileSync(`${file}.new`, `${JSON.stringify(record, null, 2)}\n`);
  renameSync(`${file}.new`, file);
}

/** One value of a built app's Info.plist. */
const info = (app: string, key: string) => run("plutil", ["-extract", key, "raw", "-o", "-", join(app, "Info.plist")]).trim();

/** Runs a program to its end and answers what it printed. `log` sends its output to a file instead. */
function run(program: string, args: readonly string[], { cwd, log, limit = 5 * MINUTE }: { cwd?: string; log?: string; limit?: number } = {}): string {
  const out = log ? openSync(log, "a") : undefined;
  const ended = spawnSync(program, args, {
    cwd,
    encoding: "utf8",
    timeout: limit,
    maxBuffer: 64 * 1024 ** 2,
    stdio: ["ignore", out ?? "pipe", out ?? "pipe"],
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  if (out !== undefined) closeSync(out);
  if (ended.status === 0) return ended.stdout ?? "";
  const how = ended.error ? ended.error.message : `exit ${ended.status ?? ended.signal}`;
  const words = log ? readFileSync(log, "utf8") : `${ended.stdout}${ended.stderr}`;
  const errors = words.split("\n").filter((line) => /error[: ]/i.test(line));
  throw new Error(`${program} ${args[0]} failed (${how}). ${(errors.length ? errors : words.trim().split("\n")).slice(-4).join(" | ").slice(0, 1200)}`);
}

/**
 * Whether a desktop build is signing right now. While one is, its keychain is on this Mac's keychain search list
 * (docs/local-code-signing.md), and Xcode may sign with the certificate it holds, which the phone's profiles do not
 * name. Xcode refuses a certificate named for it while it manages the profiles, so only the list decides.
 * A desktop build killed while signing leaves its keychain on the list; that leftover is taken off here.
 */
function desktopIsSigning(): boolean {
  const { keychain } = localCodesignPaths();
  const listed = () => parseKeychainSearchList(run(securityBin(), ["list-keychains", "-d", "user"])).includes(keychain);
  if (!listed()) return false;
  dropLocalKeychainFromSearchList({ log: say, once: false });
  return listed();
}

class Rebuild {
  private readonly root: string;
  private readonly source: string;
  private readonly stateFile: string;
  state: State;

  constructor(root: string) {
    this.root = root;
    this.source = join(root, "source");
    this.stateFile = join(root, "state.json");
    this.state = existsSync(this.stateFile) ? (JSON.parse(readFileSync(this.stateFile, "utf8")) as State) : {};
  }

  private get config(): { device: string; repo?: string } {
    return JSON.parse(readFileSync(join(this.root, "config.json"), "utf8")) as { device: string; repo?: string };
  }

  private save(change: Partial<State>): void {
    this.state = { ...this.state, ...change };
    writeRecord(this.stateFile, this.state);
  }

  private git(...args: string[]): string {
    return run("git", ["-C", this.source, ...args], { limit: 15 * MINUTE }).trim();
  }

  /** Brings the job's own checkout to main, this script included, and answers main's commit. */
  update(): string {
    if (!existsSync(join(this.source, ".git"))) {
      // Every commit without its file contents: the history says what changed, and only main's files are fetched.
      rmSync(this.source, { recursive: true, force: true });
      run("git", ["clone", "--quiet", "--filter=blob:none", "--no-checkout", "--single-branch", "--branch", "main", this.config.repo ?? REPO, this.source], { limit: 30 * MINUTE });
    }
    this.git("fetch", "--quiet", "origin", "main");
    this.git("checkout", "--quiet", "--force", "--detach", "FETCH_HEAD");
    return this.git("rev-parse", "HEAD");
  }

  /** The merges to main since the last good build that change the phone app, newest first; the newest one with no such build. */
  private merges(head: string): Merge[] {
    const built = this.state.built?.commit;
    // A main rewritten since the last build no longer holds its commit.
    const since = built && spawnSync("git", ["-C", this.source, "cat-file", "-e", `${built}^{commit}`]).status === 0;
    return this.git("log", "--first-parent", "--format=%H %ct", ...(since ? [`${built}..${head}`] : ["-1", head]), "--", ...APP_PATHS)
      .split("\n").filter(Boolean)
      .map((line) => ({ commit: line.split(" ")[0]!, at: Number(line.split(" ")[1]) * 1000 }));
  }

  /**
   * Writes the phone's generated files for the checked-out commit and answers their digest. Git holds none of them
   * (docs/testing/phone-files.md), so a checkout alone does not build. The generators' packages are installed as the
   * project's own phone builds install them, with no package's install script. pnpm comes through npm, at the version
   * package.json names: launchd's PATH holds Homebrew's Node, which brings npm and no pnpm.
   */
  private phoneFiles(log?: string): string {
    const { packageManager } = JSON.parse(readFileSync(join(this.source, "package.json"), "utf8")) as { packageManager?: string };
    // A +sha512 suffix is a checksum, not part of the version.
    const pnpm = packageManager?.split("+")[0];
    if (!pnpm?.startsWith("pnpm@")) throw new Error(`package.json's packageManager names no pnpm version: ${packageManager ?? "nothing"}.`);
    const there = { cwd: this.source, log, limit: 30 * MINUTE };
    run("npm", ["exec", "--yes", `--package=${pnpm}`, "--", "pnpm", "install", "--frozen-lockfile", "--ignore-scripts"], there);
    run("node", [MESSAGES_SCRIPT, "--compiled"], there);
    run("node", [PHONE_FILES_SCRIPT], there);
    const digest = createHash("sha256");
    const written = run("node", [PHONE_FILES_SCRIPT, "--list"], { cwd: this.source }).split("\0").filter((path) => path.startsWith("ios/"));
    for (const path of written.sort()) digest.update(`${path}\0`).update(createHash("sha256").update(readFileSync(join(this.source, path))).digest());
    return digest.digest("hex");
  }

  /**
   * Whether main's phone files differ from the last build's, asked when main moved and no path git holds changed. The
   * files are written from the desktop's code and messages, so no list of paths says when they change; writing them
   * takes about a minute, once for each commit.
   */
  private filesChanged(head: string): boolean {
    const { built, looked } = this.state;
    if (!built || built.commit === head) return false;
    if (looked?.commit === head) return looked.files !== built.files;
    let files = "";
    try {
      files = this.phoneFiles();
    } catch (error) {
      // Kept with no digest, which no build has: the build that follows fails the same way and counts as a try, and
      // the next looks do not write this commit again.
      say(`The phone's files could not be written for ${short(head)}. ${(error as Error).message}`);
    }
    this.save({ looked: { commit: head, files } });
    return files !== built.files;
  }

  tick(now: boolean): void {
    const log = join(this.root, "log.txt");
    if (existsSync(log) && statSync(log).size > LOG_MOST_BYTES) truncateSync(log);
    const head = this.update();
    const merges = this.merges(head);
    if (!now && !merges.length && this.filesChanged(head)) merges.push({ commit: head, at: Number(this.git("log", "-1", "--format=%ct", head)) * 1000 });
    const { lastStart, failed } = this.state;
    const choice = now
      ? { build: true, why: "Asked to build now." }
      : decide({ merges, lastStart: lastStart ? Date.parse(lastStart) : undefined, failed, now: Date.now() });
    say(choice.why);
    if (choice.build && desktopIsSigning()) say("A desktop build is signing, and Xcode could take its certificate, so this look builds nothing.");
    else if (choice.build) this.build(head, merges[0]?.commit ?? head);
    this.install();
  }

  private build(head: string, newest: string): void {
    const at = new Date();
    const build = `${day(at).replaceAll("-", "")}.${two(at.getHours())}${two(at.getMinutes())}`;
    // Saved before the work, so a build that dies with the job still counts toward the hour.
    this.save({ lastStart: at.toISOString() });
    say(`Building ${build} from ${short(head)}.`);
    let files: string;
    try {
      const made = this.xcodebuild(build);
      files = made.files;
      this.keep(made.app, build, head);
    } catch (error) {
      const why = (error as Error).message;
      const before = this.state.failed;
      this.save({ failed: { commit: newest, times: before?.commit === newest ? before.times + 1 : 1, why } });
      say(`Build ${build} failed. ${why}`);
      return;
    }
    this.save({ built: { commit: head, build, files }, waiting: { commit: head, build }, failed: undefined });
    say(`Built and signed ${build} in ${Math.round((Date.now() - at.getTime()) / MINUTE)} minutes.`);
  }

  /**
   * Builds and signs the alpha with the login session's Apple development identity, and answers the checked app with
   * the digest of the phone files it was built from. Every build writes them, whatever an earlier look left there.
   */
  private xcodebuild(build: string): { app: string; files: string } {
    const log = join(this.root, "build.log");
    writeFileSync(log, "");
    const files = this.phoneFiles(log);
    const library = this.libtailscale(log);
    const derived = join(this.root, "derived");
    const overlay = join(this.root, "PhoneAlpha.xcconfig");
    // The name under the icon says when the build was made ("12/22 20:06"). The Home Screen cuts a longer name short,
    // so it leaves out the app's own name, and the alpha's icon tells it from the other builds.
    const name = `INF_DISPLAY_NAME = ${build.replace(/^\d{4}(..)(..)\.(..)(..)$/, "$1/$2 $3:$4")}\n`;
    writeFileSync(overlay, `#include "${join(this.source, "ios/Infinitary/Alpha.xcconfig")}"\n${ALONE}${name}`);
    run("xcodebuild", [
      "build", "-project", "ios/Infinitary/Infinitary.xcodeproj", "-scheme", "Infinitary", "-configuration", "Release",
      // Not the phone's own id: Xcode then leaves out Swift libraries that phone's iOS holds, which the bundle check refuses.
      "-destination", "generic/platform=iOS", "-xcconfig", overlay,
      "-derivedDataPath", derived, "-clonedSourcePackagesDirPath", join(this.root, "packages"),
      "-disableAutomaticPackageResolution", "-onlyUsePackageVersionsFromResolvedFile",
      // The most a local run asks of a shared Mac (LOCAL_RUN_MAX_PROCESSORS in scripts/heavy-run-place.ts).
      "-jobs", "4",
      "-allowProvisioningUpdates", "CODE_SIGN_STYLE=Automatic", `CURRENT_PROJECT_VERSION=${build}`,
      `LIBRARY_SEARCH_PATHS=$(inherited) "${library}"`, 
      "OTHER_LDFLAGS=$(inherited) -ltailscale_ios -lresolv",
      "SWIFT_ACTIVE_COMPILATION_CONDITIONS=$(inherited) INFINITARY_LIBTAILSCALE",
    ], { cwd: this.source, log, limit: BUILD_LIMIT_MS });
    const app = join(derived, "Build/Products/Release-iphoneos/Infinitary.app");
    const made = `${info(app, "CFBundleIdentifier")} ${info(app, "CFBundleVersion")}`;
    if (made !== `${APP_ID} ${build}`) throw new Error(`Xcode made ${made}, not ${APP_ID} ${build}.`);
    run("codesign", ["--verify", "--deep", "--strict", app]);
    run("node", [BUNDLE_CHECK_SCRIPT, app], { cwd: this.source });
    return { app, files };
  }

  /** The embedded Tailscale library, built again only when its build script changes. */
  private libtailscale(log: string): string {
    const script = join(this.source, LIBTAILSCALE_SCRIPT);
    const folder = join(this.root, "libtailscale", createHash("sha256").update(readFileSync(script)).digest("hex").slice(0, 12));
    if (!existsSync(folder)) {
      const making = `${folder}.new`;
      rmSync(making, { recursive: true, force: true });
      run("bash", [script, "--out", making, "--target", "ios"], { cwd: this.source, log, limit: 30 * MINUTE });
      renameSync(making, folder);
    }
    return folder;
  }

  private builds(): string[] {
    const folder = join(this.root, "builds");
    return existsSync(folder) ? readdirSync(folder).filter((name) => /^\d{8}\.\d{4}$/.test(name)).sort().reverse() : [];
  }

  private app(build: string): string {
    return join(this.root, "builds", build, "Infinitary.app");
  }

  /** The file beside a kept app that says which commit it was built from. */
  private commitFile(build: string): string {
    return join(this.root, "builds", build, "commit");
  }

  /** Copies the app out of Xcode's folder, which the next build changes, and drops all but the newest three. */
  private keep(app: string, build: string, commit: string): void {
    mkdirSync(join(this.root, "builds", build), { recursive: true });
    writeFileSync(this.commitFile(build), commit);
    run("cp", ["-R", app, this.app(build)]);
    for (const old of this.builds().slice(KEPT_BUILDS)) rmSync(join(this.root, "builds", old), { recursive: true, force: true });
  }

  /** Reads the phone, or throws devicectl's own words, which tell a phone that is away from one that lost its pairing. */
  private phone<T>(...args: string[]): T {
    const answer = join(this.root, "phone.json");
    rmSync(answer, { force: true });
    run("xcrun", ["devicectl", "device", ...args, "--device", this.config.device, "--timeout", "60", "--json-output", answer]);
    return (JSON.parse(readFileSync(answer, "utf8")) as { result: T }).result;
  }

  /** Puts the waiting build on the phone, over the app there, and believes only the phone's own list of apps. */
  private install(): void {
    const { waiting } = this.state;
    if (!waiting) return;
    let locked: boolean;
    try {
      locked = this.phone<{ passcodeRequired: boolean }>("info", "lockState").passcodeRequired;
    } catch (error) {
      return say(`Build ${waiting.build} waits for the phone, which cannot be read. ${(error as Error).message}`);
    }
    try {
      run("xcrun", ["devicectl", "device", "install", "app", "--device", this.config.device, "--timeout", "600", this.app(waiting.build)], { limit: 15 * MINUTE });
    } catch (error) {
      if (locked) return say(`Build ${waiting.build} waits for the phone to be unlocked. ${(error as Error).message}`);
      throw error;
    }
    let found: string | undefined;
    try {
      found = this.phone<{ apps: { bundleVersion: string }[] }>("info", "apps", "--bundle-id", APP_ID).apps[0]?.bundleVersion;
    } catch (error) {
      throw new Error(`Installed ${waiting.build}, but the phone could not be read after. ${(error as Error).message}`);
    }
    if (found !== waiting.build) throw new Error(`Installed ${waiting.build}, but the phone lists ${found ?? "no alpha"}.`);
    const at = new Date();
    this.save({ waiting: undefined, installed: { ...waiting, at: at.toISOString() } });
    say(`Build ${waiting.build} from ${short(waiting.commit)} is on the phone.`);
    this.recordInstall(waiting, at);
  }

  /**
   * Records which alpha is on the phone. The record is meant to be quoted in public release notes, so it says the day
   * of the install and not the moment, which state.json has.
   */
  private recordInstall({ commit, build }: { commit: string; build: string }, at: Date): void {
    if (!existsSync(APP_FOLDER)) return;
    mkdirSync(join(APP_FOLDER, ".switch"), { recursive: true });
    writeRecord(join(APP_FOLDER, ".switch/phone-install.json"), {
      version: `${info(this.app(build), "CFBundleShortVersionString")}+${build}`, commit, installedAt: day(at),
    });
  }

  putBack(build: string): void {
    if (!this.builds().includes(build)) throw new Error(`No kept build ${build}. Kept: ${this.builds().join(", ") || "none"}.`);
    this.save({ waiting: { commit: readFileSync(this.commitFile(build), "utf8"), build } });
    this.install();
  }
}

const SQLITE_BUSY = 5;

/** Runs the work while no other run holds the folder. SQLite's own file lock ends with its process, however that ends. */
function alone(root: string, work: () => void): void {
  mkdirSync(root, { recursive: true });
  const lock = new DatabaseSync(join(root, "lock"), { timeout: 0 });
  try {
    lock.exec("BEGIN EXCLUSIVE");
  } catch (error) {
    if ((error as { errcode?: number }).errcode !== SQLITE_BUSY) throw error;
    say("A rebuild is already running; leaving it alone.");
    return;
  }
  try {
    work();
  } finally {
    lock.close();
  }
}

const escaped = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

function agent(label: string) {
  const domain = `gui/${process.getuid!()}`;
  const file = join(homedir(), "Library/LaunchAgents", `${label}.plist`);
  return { domain, file, stop: () => void spawnSync("launchctl", ["bootout", `${domain}/${label}`]) };
}

function installAgent(root: string, label: string, device: string, script: string | undefined, wrap: string | undefined): void {
  for (const tool of ["node", "npm", "go", "git", "xcodebuild", "xcrun"])
    if (spawnSync("/usr/bin/which", [tool], { env: { PATH: AGENT_PATH } }).status !== 0) throw new Error(`The background job needs ${tool} on ${AGENT_PATH}.`);
  mkdirSync(root, { recursive: true });
  const configFile = join(root, "config.json");
  const kept = existsSync(configFile) ? (JSON.parse(readFileSync(configFile, "utf8")) as object) : {};
  writeFileSync(configFile, `${JSON.stringify({ ...kept, device }, null, 2)}\n`);
  const { domain, file, stop } = agent(label);
  stop();
  if (!script) alone(root, () => void new Rebuild(root).update());
  const program = [
    ...(wrap?.split(" ").filter(Boolean) ?? []),
    "/usr/bin/env", "node", script ?? join(root, "source/scripts/phone-alpha.ts"), "tick", "--root", root,
  ];
  const log = join(root, "log.txt");
  // No ProcessType: launchd then runs the job below the Mac's other work, which a build nobody waits for should yield to.
  writeFileSync(file, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${escaped(label)}</string>
<key>ProgramArguments</key><array>${program.map((part) => `<string>${escaped(part)}</string>`).join("")}</array>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>${AGENT_PATH}</string></dict>
<key>RunAtLoad</key><true/>
<key>StartInterval</key><integer>${LOOK_EVERY_SECONDS}</integer>
<key>StandardOutPath</key><string>${escaped(log)}</string>
<key>StandardErrorPath</key><string>${escaped(log)}</string>
</dict></plist>
`);
  // launchd refuses a label until the job it just stopped has fully ended.
  for (let tries = 1; ; tries++) {
    const { status, stderr } = spawnSync("launchctl", ["bootstrap", domain, file], { encoding: "utf8" });
    if (status === 0) break;
    if (tries === 20) throw new Error(`launchd did not take ${file}. ${stderr.trim()}`);
    spawnSync("sleep", ["0.5"]);
  }
  say(`${label} looks at main every ${LOOK_EVERY_SECONDS / 60} minutes. Its log is ${log}.`);
}

function main(): void {
  const { values, positionals: [command, build] } = parseArgs({
    allowPositionals: true,
    options: {
      root: { type: "string" }, label: { type: "string" }, device: { type: "string" },
      script: { type: "string" }, wrap: { type: "string" }, now: { type: "boolean" },
    },
  });
  const root = resolve(values.root ?? join(homedir(), "Library/Application Support/infinitary-phone-alpha"));
  const label = values.label ?? LABEL;
  if (command === "tick" || (command === "install" && build)) {
    alone(root, () => {
      const rebuild = new Rebuild(root);
      if (command === "tick") rebuild.tick(values.now ?? false);
      else rebuild.putBack(build!);
      // A health check wrapped around the job reads this: main's phone app stays unbuilt until a later build passes.
      if (rebuild.state.failed) process.exitCode = 1;
    });
  } else if (command === "install-agent" && values.device) {
    installAgent(root, label, values.device, values.script && resolve(values.script), values.wrap);
  } else if (command === "remove-agent") {
    const { file, stop } = agent(label);
    stop();
    rmSync(file, { force: true });
    say(`${label} is stopped and will not start again.`);
  } else {
    throw new Error("Usage: phone-alpha.ts tick [--now] | install <build> | install-agent --device <id> | remove-agent");
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    say((error as Error).message);
    process.exitCode = 1;
  }
}
