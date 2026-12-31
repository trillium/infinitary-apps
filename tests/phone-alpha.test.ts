import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  closeSync,
  constants,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { decide } from "../scripts/phone-alpha.ts";
import { scratchDir } from "./helpers/scratchDirs.ts";

// Intent (the fork owner's ask, Dec 2026: rebuild and reinstall the iPhone alpha by itself after merges): a merge that
// changes the phone app is built from main and put on the phone; merges share a build, at most one an hour; nothing
// app-facing builds nothing; only one build runs at a time; a phone out of reach gets its build later. Their second
// ask, the same month: the name under the icon says the month, day, hour and minute of the build.
// And from the owner's plan for the fork's releases, the same month: a record says which alpha is on the phone.
// And from the bug of Dec 23, 2026: a desktop build killed while signing left its keychain where Xcode looks, and Xcode
// picked that keychain's certificate, which the phone's profiles do not name, so the alpha did not build.
// And from the bug of Dec 30, 2026: upstream 0.8.23 took the phone's generated files out of git, so the job's checkout
// held none, Xcode found no Resources folder and the alpha did not build; a change to what they are written from no
// longer touched a path under ios/ either, so it would have made no build due.
// It runs here on a real scratch repository, with stand-ins for Xcode, for the Mac's keychain search list and for a phone
// that keeps what it is given.

vi.setConfig({ testTimeout: 60_000 });

const script = resolve("scripts/phone-alpha.ts");
const MINUTE = 60_000;
const LIBTAILSCALE = "scripts/build-phone-tailscale.sh";
const MESSAGES = "messages/en.json";
const STRINGS =
  "ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/Resources/en.lproj/Localizable.strings";
/** BSD open(2)'s shared lock, which the desktop's signing lease is taken with and node does not name. */
const O_SHLOCK = 0x10;
const LOGIN_KEYCHAIN = "/Users/test/Library/Keychains/login.keychain-db";

/**
 * The checkout's own writer of the phone's files, which git does not hold: one strings file, written from the messages,
 * and listed as the real one lists what it wrote. It refuses a catalog it is told is bad.
 */
const PHONE_FILES = `import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
const out = "${STRINGS}";
if (process.argv.includes("--list")) process.stdout.write(existsSync(out) ? out + "\\0" : "");
else if (existsSync(join(process.env.WORLD, "unwritable"))) {
  console.error("error: en.json: a message has no words");
  process.exit(1);
} else {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, readFileSync("${MESSAGES}"));
}
`;

/**
 * xcodebuild notes the commit it built and the strings it found, and makes an app that carries the build number and the
 * name it was asked for. Without the phone's files it fails in the words Xcode 27.2 used, and so it does with the
 * desktop's signing keychain on the search list.
 */
const XCODEBUILD = `
while [ $# -gt 0 ]; do
  case "$1" in
    -derivedDataPath) derived=$2; shift;;
    -xcconfig) name=$(sed -n 's/^INF_DISPLAY_NAME = //p' "$2"); shift;;
    CURRENT_PROJECT_VERSION=*) build=\${1#*=};;
  esac
  shift
done
[ -e "${STRINGS}" ] || {
  echo "error: The file “Resources” couldn’t be opened because there is no such file. (in target 'InfinitaryKit_InfinitaryKit' from project 'InfinitaryKit')"
  exit 65
}
git rev-parse HEAD >> "$WORLD/built"
cat "${STRINGS}" >> "$WORLD/words"
while [ -e "$WORLD/slow" ]; do sleep 0.05; done
[ -e "$WORLD/broken" ] && { echo "Chat.swift:12:3: error: cannot find 'x' in scope"; exit 65; }
grep -q infinitary-local "$INFINITARY_FAKE_SEARCH_LIST" && {
  echo "error: Provisioning profile \\"iOS Team Provisioning Profile: *\\" doesn't include signing certificate \\"Apple Development: Created via API (ABCDE12345)\\"."
  exit 65
}
app="$derived/Build/Products/Release-iphoneos/Infinitary.app"
mkdir -p "$app"
printf 'CFBundleIdentifier com.trillium.infinitary\\nCFBundleShortVersionString 0.8.20\\nCFBundleVersion %s\\nCFBundleDisplayName %s\\n' "$build" "$name" > "$app/Info.plist"`;

/** devicectl on a paired phone: it answers in the shapes devicectl wrote for a real one, or fails while it is away. */
const XCRUN = `
what="$3 $4"
[ -e "$WORLD/away" ] && { echo "ERROR: The specified device was not found."; exit 1; }
for last; do :; done
case "$what" in
  "info lockState") echo '{"result":{"passcodeRequired":false,"unlockedSinceBoot":true}}' > "$last";;
  "install app") [ -e "$WORLD/refuses" ] || {
    sed -n 's/^CFBundleVersion //p' "$last/Info.plist" > "$WORLD/phone"
    sed -n 's/^CFBundleDisplayName //p' "$last/Info.plist" > "$WORLD/name"; };;
  "info apps") echo '{"result":{"apps":[{"bundleIdentifier":"com.trillium.infinitary","bundleVersion":"'"$(cat "$WORLD/phone")"'"}]}}' > "$last";;
esac`;

function world() {
  const root = realpathSync(scratchDir("phone-alpha-"));
  const at = (name: string) => join(root, name);
  const write = (path: string, text: string) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  const tool = (name: string, body: string) => {
    write(at(`bin/${name}`), `#!/bin/bash\n${body}\n`);
    chmodSync(at(`bin/${name}`), 0o755);
  };
  tool("xcodebuild", XCODEBUILD);
  tool("xcrun", XCRUN);
  tool("codesign", "exit 0");
  tool("npm", `echo "$*" >> "$WORLD/npm"`);
  tool("plutil", `sed -n "s/^$2 //p" "$6"`);

  const git = (date: Date, ...args: string[]) =>
    execFileSync(
      "git",
      ["-C", at("main"), "-c", "user.name=Test", "-c", "user.email=t@example.invalid", ...args],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          GIT_AUTHOR_DATE: date.toISOString(),
          GIT_COMMITTER_DATE: date.toISOString(),
        },
      },
    ).trim();
  /** Lands a change to one file on main, two hours ago so it has settled, and answers its commit. */
  const merge = (path: string, text = `// ${Math.random()}\n`) => {
    const date = new Date(Date.now() - 120 * MINUTE);
    write(join(at("main"), path), text);
    git(date, "add", "-A");
    git(date, "commit", "--quiet", "-m", `change ${path}`);
    return git(date, "rev-parse", "HEAD");
  };
  mkdirSync(at("main"));
  git(new Date(), "init", "--quiet", "--initial-branch=main");
  git(new Date(), "config", "uploadpack.allowFilter", "true");
  write(join(at("main"), LIBTAILSCALE), `mkdir -p "$2"\n`);
  write(at("main/scripts/phone-bundle-loads.ts"), "");
  write(at("main/package.json"), JSON.stringify({ packageManager: "pnpm@11.1.2+sha512.0a1b" }));
  write(at("main/scripts/generate-messages.ts"), "");
  write(at("main/scripts/phone-files.ts"), PHONE_FILES);
  write(at(`main/${MESSAGES}`), "Hello\n");
  merge("ios/Infinitary/Infinitary/Chat.swift");
  write(at("job/config.json"), JSON.stringify({ device: "a-phone", repo: `file://${at("main")}` }));

  const appFolder = "home/Library/Application Support/infinitary/work/app";
  mkdirSync(at(appFolder), { recursive: true });

  const signingKeychain = at("signing/infinitary-local.keychain-db");
  mkdirSync(at("signing"));
  write(at("search-list"), `${LOGIN_KEYCHAIN}\n`);

  const command = ["--root", at("job")];
  const env = {
    ...process.env,
    INFINITARY_LOCAL_CODESIGN_DIR: at("signing"),
    INFINITARY_SECURITY_BIN: resolve("tests/fixtures/local-codesign/security.sh"),
    INFINITARY_FAKE_SECURITY_LOG: at("security.log"),
    INFINITARY_FAKE_SEARCH_LIST: at("search-list"),
    WORLD: root,
    HOME: at("home"),
    PATH: `${at("bin")}:${process.env.PATH}`,
  };
  const lines = (name: string) =>
    existsSync(at(name)) ? readFileSync(at(name), "utf8").trim().split("\n") : [];
  return {
    merge,
    run: (...args: string[]) => {
      const { status, stdout, stderr } = spawnSync("node", [script, ...args, ...command], {
        encoding: "utf8",
        env,
        timeout: 20_000,
      });
      return { status, said: stdout + stderr };
    },
    start: (...args: string[]) =>
      spawn("node", [script, ...args, ...command], { env, stdio: "ignore" }),
    /** The commits Xcode built, oldest first. */
    built: () => lines("built"),
    /** The strings each build found in the checkout, oldest first. */
    words: () => lines("words"),
    /** What npm was asked to run, oldest first. */
    npm: () => lines("npm"),
    /** The build number on the phone. */
    phone: () => lines("phone")[0],
    /** The name under the icon on the phone. */
    name: () => lines("name")[0],
    kept: () => readdirSync(at("job/builds")).sort(),
    /** The keychains Xcode looks in. */
    searchList: () => lines("search-list"),
    /** A desktop build starts signing: its keychain joins the list, and it holds the signing lease until it is killed. */
    desktopSigns: () => {
      write(at("search-list"), `${LOGIN_KEYCHAIN}\n${signingKeychain}\n`);
      const lease = openSync(
        at("signing/signing.lease"),
        constants.O_RDONLY | constants.O_CREAT | O_SHLOCK,
        0o600,
      );
      return { killed: () => closeSync(lease) };
    },
    /** The record of the alpha on the phone. */
    installRecord: () => {
      const file = at(`${appFolder}/.switch/phone-install.json`);
      return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as unknown) : undefined;
    },
    set: (name: "away" | "broken" | "slow" | "refuses" | "unwritable", on: boolean) =>
      on ? writeFileSync(at(name), "") : rmSync(at(name)),
    /** A build an earlier run made and kept. */
    keptBefore: (build: string, commit = "0".repeat(40)) => {
      write(at(`job/builds/${build}/commit`), commit);
      write(
        at(`job/builds/${build}/Infinitary.app/Info.plist`),
        `CFBundleShortVersionString 0.8.19\nCFBundleVersion ${build}\n`,
      );
    },
    /** Moves the last build's start back in time instead of waiting. */
    anHourPasses: () => {
      const file = at("job/state.json");
      const state = JSON.parse(readFileSync(file, "utf8")) as { lastStart: string };
      state.lastStart = new Date(Date.parse(state.lastStart) - 61 * MINUTE).toISOString();
      writeFileSync(file, JSON.stringify(state));
    },
  };
}

describe("the alpha's rebuild after a merge", () => {
  it("builds main and installs it, then builds nothing for a desktop or test change", () => {
    const { merge, run, built, phone, kept, anHourPasses } = world();
    expect(run("tick").status).toBe(0);
    expect(built()).toHaveLength(1);
    expect(kept()).toEqual([phone()]);

    merge("src/main/index.ts");
    merge("ios/Infinitary/InfinitaryUITests/ChatTests.swift");
    merge("ios/Infinitary/InfinitaryKit/Tests/LinkTests.swift");
    anHourPasses();
    expect(run("tick").status).toBe(0);
    expect(built()).toHaveLength(1);
  });

  it("writes the phone's files, which git does not hold, before each build", () => {
    const { run, built, words, npm } = world();
    expect(run("tick").status).toBe(0);
    expect(built()).toHaveLength(1);
    expect(words()).toEqual(["Hello"]);
    expect(npm()).toEqual([
      "exec --yes --package=pnpm@11.1.2 -- pnpm install --frozen-lockfile --ignore-scripts",
    ]);
  });

  it("builds when a merge changes only what the phone's files are written from", () => {
    const { merge, run, built, words, anHourPasses } = world();
    run("tick");
    const reworded = merge(MESSAGES, "Hello there\n");
    anHourPasses();
    expect(run("tick").status).toBe(0);
    expect(built().at(-1)).toBe(reworded);
    expect(words()).toEqual(["Hello", "Hello there"]);

    merge("src/main/index.ts");
    anHourPasses();
    expect(run("tick").status).toBe(0);
    expect(built()).toHaveLength(2);
  });

  it("counts a main whose phone files cannot be written as one that does not build", () => {
    const { merge, run, built, words, set, anHourPasses } = world();
    run("tick");
    set("unwritable", true);
    merge(MESSAGES, "\n");
    anHourPasses();
    expect(run("tick")).toMatchObject({
      status: 1,
      said: expect.stringContaining("a message has no words"),
    });
    expect(built()).toHaveLength(1);

    set("unwritable", false);
    const mended = merge(MESSAGES, "Hello again\n");
    anHourPasses();
    expect(run("tick").status).toBe(0);
    expect(built().at(-1)).toBe(mended);
    expect(words()).toEqual(["Hello", "Hello again"]);
  });

  it("names the app on the phone after the month, day, hour and minute of its build", () => {
    const { run, phone, name } = world();
    run("tick");
    const [, month, day, hour, minute] = /^\d{4}(\d\d)(\d\d)\.(\d\d)(\d\d)$/.exec(phone()!)!;
    expect(name()).toBe(`${month}/${day} ${hour}:${minute}`);
  });

  it("gives the merges of one hour a single build, from the newest", () => {
    const { merge, run, built, anHourPasses } = world();
    run("tick");
    merge("ios/Infinitary/InfinitaryKit/Sources/Link.swift");
    merge("ios/Infinitary/Infinitary/Home.swift");
    const newest = merge(LIBTAILSCALE, `mkdir -p "$2" # a newer Tailscale\n`);
    run("tick");
    expect(built()).toHaveLength(1);

    anHourPasses();
    run("tick");
    anHourPasses();
    run("tick");
    expect(built().slice(1)).toEqual([newest]);
  });

  it("keeps a build for a phone that is away and installs it when the phone answers", () => {
    const { run, built, phone, kept, set } = world();
    set("away", true);
    expect(run("tick")).toMatchObject({
      status: 0,
      said: expect.stringContaining("The specified device was not found."),
    });
    expect(phone()).toBeUndefined();
    set("away", false);
    run("tick");
    expect(phone()).toBe(kept()[0]);
    expect(built()).toHaveLength(1);
  });

  it("does not count an install the phone does not show", () => {
    const { run, phone, kept, set } = world();
    set("refuses", true);
    expect(run("tick").status).toBe(1);
    set("refuses", false);
    expect(run("tick").status).toBe(0);
    expect(phone()).toBe(kept()[0]);
  });

  it("keeps the newest three builds and puts an older one back when asked", () => {
    const { run, phone, kept, keptBefore } = world();
    for (const build of ["20261201.0900", "20261202.0900", "20261203.0900"]) keptBefore(build);
    run("tick");
    expect(kept()).toEqual(["20261202.0900", "20261203.0900", phone()]);
    expect(run("install", "20261203.0900").status).toBe(0);
    expect(phone()).toBe("20261203.0900");
    expect(run("install", "20261201.0900").status).toBe(1);
  });

  it("records which alpha is on the phone, once it is there", () => {
    const { run, built, phone, set, keptBefore, installRecord } = world();
    const today = () => new Date().toLocaleDateString("en-CA");
    const before = today();
    const older = "9a6e2c4b7d1f08355e6b1c9d2a7f4e80b3c5d6f1";
    keptBefore("20261203.0900", older);
    set("away", true);
    run("tick");
    expect(installRecord()).toBeUndefined();

    set("away", false);
    run("tick");
    expect(installRecord()).toEqual({
      version: `0.8.20+${phone()}`,
      commit: built()[0],
      installedAt: expect.toSatisfy((day: string) => [before, today()].includes(day)),
    });

    run("install", "20261203.0900");
    expect(installRecord()).toMatchObject({ version: "0.8.19+20261203.0900", commit: older });
  });

  it("leaves a running build alone, even when asked to build now", async () => {
    const { run, start, built, set } = world();
    set("slow", true);
    const first = start("tick");
    const ended = new Promise((done) => first.once("exit", done));
    await vi.waitFor(() => expect(built()).toHaveLength(1), 30_000);
    const second = run("tick", "--now");
    set("slow", false);
    expect(second).toMatchObject({ status: 0, said: expect.stringContaining("already running") });
    expect(await ended).toBe(0);
    expect(built()).toHaveLength(1);
  });

  it.runIf(process.platform === "darwin")(
    "builds nothing while a desktop build is signing, and takes off the keychain a killed one left",
    () => {
      const { run, built, phone, kept, searchList, desktopSigns } = world();
      const desktop = desktopSigns();
      const during = searchList();
      expect(run("tick")).toMatchObject({
        status: 0,
        said: expect.stringContaining("A desktop build is signing"),
      });
      expect(built()).toEqual([]);
      expect(searchList()).toEqual(during);

      desktop.killed();
      expect(run("tick").status).toBe(0);
      expect(searchList()).toEqual([LOGIN_KEYCHAIN]);
      expect(phone()).toBe(kept()[0]);
      expect(built()).toHaveLength(1);
    },
  );

  it("tries a main that does not build three times, then waits for a change to the app or this script", () => {
    const { merge, run, built, phone, set, anHourPasses } = world();
    set("broken", true);
    for (let hour = 0; hour < 5; hour++) {
      const { status } = run("tick");
      expect(status).toBe(1);
      merge("src/main/index.ts");
      anHourPasses();
    }
    expect(built()).toHaveLength(3);
    expect(phone()).toBeUndefined();

    set("broken", false);
    const fix = merge("scripts/phone-alpha.ts");
    expect(run("tick").status).toBe(0);
    expect(built().at(-1)).toBe(fix);
    expect(phone()).toBeDefined();
  });
});

describe("when a build is due", () => {
  const at = (clock: string) => Date.parse(`2026-12-22T${clock}:00Z`);
  const due = (now: string, merges: string[], lastStart = "09:00") =>
    decide({
      merges: merges.map((time) => ({ commit: time, at: at(time) })),
      lastStart: at(lastStart),
      now: at(now),
    }).build;

  it("waits for merges to settle, but not for a stream of them", () => {
    expect(due("12:09", ["12:00"])).toBe(false);
    expect(due("12:10", ["12:00"])).toBe(true);
    expect(due("12:29", ["12:28", "12:14", "12:00"])).toBe(false);
    expect(due("12:30", ["12:28", "12:14", "12:00"])).toBe(true);
  });

  it("starts no build within an hour of the last one", () => {
    expect(due("12:59", ["12:05"], "12:00")).toBe(false);
    expect(due("13:00", ["12:05"], "12:00")).toBe(true);
  });
});
