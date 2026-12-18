/**
 * The fork's guard for a crew's test runs on a physical phone (docs/ios.md, "The fork's crew variant").
 *
 *   node scripts/phone-crew-device.ts xcodebuild <xcodebuild arguments>
 *   node scripts/phone-crew-device.ts devicectl <devicectl arguments>
 *
 * It runs `xcodebuild` with the crew overlay, `Crew.xcconfig`, and `xcrun devicectl` as given, once nothing in the run
 * would build, install, open or close a build the fork's owner uses on their phone: the alpha, the stable or the App
 * Store app. Everything it refuses, it refuses before the command starts, so a refusal leaves the phone as it was.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const IOS = join(dirname(fileURLToPath(import.meta.url)), "..", "ios", "Infinitary");
const CREW_OVERLAY = "Crew.xcconfig";
const RULE = `A crew's test run on a phone builds ${CREW_OVERLAY} (docs/ios.md, "The fork's crew variant").`;

/** The owner's ids, the App Store app's, the alpha's and the stable's bases and the group the last two share, beside the crew build's base. */
export type PhoneBases = { captain: string[]; crew: string };
/** One target's settings as `xcodebuild -showBuildSettings -json` answers them. */
export type TargetSettings = { target?: string; buildSettings: Record<string, string | undefined> };
/** What the guard reads from the Mac; a test hands its own readings. */
export type GuardReadings = {
  settings: (args: string[]) => TargetSettings[];
  swiftFiles: (dir: string) => { path: string; text: string }[];
  /** A built test run (`.xctestrun`) or Info.plist as text. */
  plist: (path: string) => string;
  /** The `.xctestrun` files of a derived data folder. */
  testRuns: (derivedData: string) => string[];
  exists: (path: string) => boolean;
};

/** A setting's value in an overlay's own lines, the last assignment winning, as Xcode reads them. */
export function overlayValue(text: string, name: string): string | undefined {
  let value: string | undefined;
  for (const line of text.split("\n")) {
    const match = line.replace(/\/\/.*$/, "").match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (match?.[1] === name) value = match[2];
  }
  return value || undefined;
}

/**
 * The ids as the project file and the overlays beside this script name them, so a renamed variant needs no second edit
 * here: the project file's own `INF_BASE_ID` is the App Store app's, which the owner may have on the same phone.
 */
export function readPhoneBases(dir: string = IOS): PhoneBases {
  const read = (file: string, name: string) => overlayValue(readFileSync(join(dir, file), "utf8"), name);
  const project = readFileSync(join(dir, "Infinitary.xcodeproj", "project.pbxproj"), "utf8");
  const captain = [
    ...[...project.matchAll(/\bINF_BASE_ID = "?([^";]+)"?;/g)].map((match) => match[1]),
    ...["Alpha.xcconfig", "Stable.xcconfig"].flatMap((file) => [read(file, "INF_BASE_ID"), read(file, "INF_SHARED_GROUP")]),
  ].filter((id): id is string => !!id);
  const crew = read(CREW_OVERLAY, "INF_BASE_ID");
  if (!crew || captain.length < 3) throw new Error(`The phone project in ${dir} names no crew or owner ids.`);
  return { captain: [...new Set(captain)], crew };
}

/**
 * The first id in `text` that belongs to the owner's builds. An id belongs to the longest base it is or extends by whole
 * parts, so the crew's `com.trillium.infinitary.crew.uitests` is the crew's, not the alpha's; a part before it, such as a
 * team prefix or `group.`, is read past.
 */
export function captainId(text: string, bases: PhoneBases): string | undefined {
  const known = [...bases.captain, bases.crew];
  for (const token of text.match(/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+/g) ?? []) {
    const parts = token.split(".");
    for (let start = 0; start < parts.length; start++) {
      const id = parts.slice(start).join(".");
      const owner = known.filter((base) => id === base || id.startsWith(`${base}.`)).sort((a, b) => b.length - a.length)[0];
      if (owner && bases.captain.includes(owner)) return token;
    }
  }
  return undefined;
}

const valuesOf = (args: readonly string[], option: string) =>
  args.flatMap((arg, index) => (arg === option && index + 1 < args.length ? [args[index + 1]!] : []));
const BUILDS = ["build", "build-for-testing", "test", "archive", "analyze", "install"];
const TESTS = ["build-for-testing", "test", "test-without-building"];
const SETTINGS_OPTIONS = ["-project", "-workspace", "-scheme", "-configuration", "-sdk", "-destination", "-xcconfig"];

/** The xcodebuild arguments to run, or why the run is refused. `cwd` is where xcodebuild would start. */
export function guardXcodebuild(
  given: readonly string[],
  bases: PhoneBases,
  read: GuardReadings,
  cwd: string,
): { args: string[] } | { refused: string } {
  const named = given.map((arg) => captainId(arg, bases)).find(Boolean);
  if (named) return { refused: `the arguments name ${named}, the owner's own build` };
  const other = valuesOf(given, "-xcconfig").find((file) => basename(file) !== CREW_OVERLAY);
  if (other) return { refused: `-xcconfig ${other} is not ${CREW_OVERLAY}` };
  const project = valuesOf(given, "-project")[0];
  const projectDir = project ? dirname(resolve(cwd, project)) : cwd;
  const args = [...given];
  if (!args.includes("-xcconfig") && !args.includes("-xctestrun")) {
    const overlay = join(projectDir, CREW_OVERLAY);
    if (!read.exists(overlay)) return { refused: `no ${CREW_OVERLAY} beside the project in ${projectDir}` };
    args.unshift("-xcconfig", overlay);
  }
  const actions = args.filter((arg) => [...BUILDS, ...TESTS].includes(arg));
  const building = actions.find((action) => BUILDS.includes(action)) ?? (actions.length ? undefined : "build");
  if (building) {
    const settingsArgs = [building, "-showBuildSettings", "-json",
      ...SETTINGS_OPTIONS.flatMap((option) => valuesOf(args, option).flatMap((value) => [option, value])),
      // A build setting is written in capitals, so an option's value such as `id=<device>` is never read as one.
      ...args.filter((arg) => /^[A-Z][A-Z0-9_]*(\[[^\]]*\])?=/.test(arg))];
    for (const { target, buildSettings } of read.settings(settingsArgs)) {
      for (const name of ["PRODUCT_BUNDLE_IDENTIFIER", "INF_BASE_ID", "INF_SHARED_GROUP"]) {
        const id = captainId(buildSettings[name] ?? "", bases);
        if (id) return { refused: `it would build ${target ?? "a target"} with ${name} ${id}, the owner's own build` };
      }
    }
  }
  if (actions.some((action) => TESTS.includes(action))) {
    for (const dir of ["InfinitaryUITests", "InfinitaryTests"]) {
      for (const { path, text } of read.swiftFiles(join(projectDir, dir))) {
        const rows = text.split("\n");
        const line = rows.findIndex((row) => captainId(row, bases));
        if (line >= 0) return { refused: `${path}:${line + 1} names ${captainId(rows[line]!, bases)}, which a test would open or close` };
      }
    }
  }
  if (actions.includes("test-without-building")) {
    const derived = valuesOf(args, "-derivedDataPath")[0];
    const runs = [...valuesOf(args, "-xctestrun"), ...(derived ? read.testRuns(resolve(cwd, derived)) : [])];
    if (!runs.length) return { refused: "test-without-building names no -xctestrun or -derivedDataPath whose built test run the guard can read" };
    for (const run of runs) {
      const id = captainId(read.plist(resolve(cwd, run)), bases);
      if (id) return { refused: `the built test run ${run} names ${id}: build it again through this guard` };
    }
  }
  return { args };
}

// The devicectl commands a crew's test run needs. Every other one can reach the owner's build without naming it, such
// as `device reboot`, which closes every app, or `device process terminate`, which stops a process by its number.
const DEVICECTL_COMMANDS = [["list", "devices"], ["device", "info"], ["device", "install", "app"], ["device", "uninstall", "app"],
  ["device", "process", "launch"], ["device", "capture"], ["device", "copy", "from"]];
// devicectl's own options, which may stand before and between its command's words; the first three take a value.
const DEVICECTL_VALUE_OPTIONS = ["-t", "--timeout", "-j", "--json-output", "-l", "--log-output"];
const DEVICECTL_FLAGS = ["-v", "--verbose", "-q", "--quiet", "--omit-deprecated-fields-in-json"];

/** The devicectl arguments to run, or why the run is refused. */
export function guardDevicectl(
  given: readonly string[],
  bases: PhoneBases,
  cwd: string,
  bundleIds: (app: string) => string[],
): { args: string[] } | { refused: string } {
  const named = given.map((arg) => captainId(arg, bases)).find(Boolean);
  if (named) return { refused: `the arguments name ${named}, the owner's own build` };
  const words: string[] = [];
  for (let at = 0; at < given.length; at++) {
    const arg = given[at]!;
    if (DEVICECTL_VALUE_OPTIONS.includes(arg)) at++;
    else if (DEVICECTL_FLAGS.includes(arg) || DEVICECTL_VALUE_OPTIONS.some((option) => arg.startsWith(`${option}=`))) continue;
    else if (arg.startsWith("-")) break;
    else words.push(arg);
  }
  const command = DEVICECTL_COMMANDS.find((each) => each.every((word, at) => words[at] === word));
  if (!command)
    return { refused: `devicectl ${words.join(" ") || "with no command"} is not a command a crew's test run needs, and it may close or change the owner's build: a run uses ${DEVICECTL_COMMANDS.map((each) => each.join(" ")).join(", ")}` };
  if (command.join(" ") === "device install app") {
    const apps = given.filter((arg) => /\.app\/?$/.test(arg));
    if (!apps.length) return { refused: "device install app names no .app folder whose ids the guard can read" };
    for (const app of apps) {
      const id = bundleIds(resolve(cwd, app)).map((bundle) => captainId(bundle, bases)).find(Boolean);
      if (id) return { refused: `${app} is ${id}, the owner's own build` };
    }
  }
  return { args: [...given] };
}

function macReadings(): GuardReadings {
  return {
    settings: (args) => JSON.parse(execFileSync("xcodebuild", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "inherit"] })),
    swiftFiles: (dir) => (existsSync(dir) ? readdirSync(dir, { recursive: true, encoding: "utf8" }) : [])
      .filter((file) => file.endsWith(".swift"))
      .map((file) => ({ path: join(dir, file), text: readFileSync(join(dir, file), "utf8") })),
    plist: (path) => execFileSync("plutil", ["-convert", "json", "-o", "-", path], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }),
    testRuns: (derived) => {
      const products = join(derived, "Build", "Products");
      return existsSync(products) ? readdirSync(products).filter((file) => file.endsWith(".xctestrun")).map((file) => join(products, file)) : [];
    },
    exists: existsSync,
  };
}

/** The app's own id and each of its parts', read from their Info.plist files. */
function macBundleIds(app: string): string[] {
  const id = (plist: string) => execFileSync("plutil", ["-extract", "CFBundleIdentifier", "raw", "-o", "-", plist], { encoding: "utf8" }).trim();
  const plugins = join(app, "PlugIns");
  const parts = existsSync(plugins) ? readdirSync(plugins).filter((part) => part.endsWith(".appex")) : [];
  return [id(join(app, "Info.plist")), ...parts.map((part) => id(join(plugins, part, "Info.plist")))];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [tool, ...rest] = process.argv.slice(2);
  if (tool !== "xcodebuild" && tool !== "devicectl") {
    console.error("Usage: node scripts/phone-crew-device.ts xcodebuild|devicectl <arguments>");
    process.exit(2);
  }
  const bases = readPhoneBases();
  const read = macReadings();
  const outcome = tool === "xcodebuild"
    ? guardXcodebuild(rest, bases, read, process.cwd())
    : guardDevicectl(rest, bases, process.cwd(), macBundleIds);
  if ("refused" in outcome) {
    console.error(`Refused before anything ran: ${outcome.refused}. ${RULE}`);
    process.exit(1);
  }
  const run = tool === "xcodebuild" ? spawnSync("xcodebuild", outcome.args, { stdio: "inherit" })
    : spawnSync("xcrun", ["devicectl", ...outcome.args], { stdio: "inherit" });
  process.exit(run.status ?? 1);
}
