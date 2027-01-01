import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  addAnswers,
  alive,
  appSwitchStandIns,
  factsFile,
  jobBundle,
  makeBundle,
  marker,
  onMac,
  options,
  readResult,
  ready,
  rmAnswers,
  rmFile,
  sh,
  startLoadRun,
  startV1,
  type World,
  world,
} from "./helpers/fork_appSwitchWorld.ts";

// Intent (FORK-765, part switch-guards): a hot fix for a live outage must not be undone by a later
// build, and a switch must not bounce the home inside the Mac's quiet hours. The hold and the kept
// fixes are two files in the .switch folder, each written by a subcommand of the script. These
// cases run the real script on stand-in bundles under a scratch home with a set clock, and a
// scratch git checkout whose commits the stand-in bundles name.
// The switch itself is rehearsed in tests/app-switch.test.ts, on the same stand-ins.

vi.setConfig({ testTimeout: 60_000 });

appSwitchStandIns();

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
  /** The version of the build launchd starts the run job from. */
  const live = (w: World) => marker(jobBundle(w));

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

    // Intent (the part's third point): before, the wait for a load run could carry a switch
    // accepted at 00:54 into the hold, where it was refused; now nothing waits for the load run.
    it("a load run does not carry a switch accepted before the hold into it: the switch starts at once", async () => {
      const { w, bundle, base } = setup();
      const v2 = bundle("0.8.17-fork.2", "a".repeat(40));
      await ready(w, 2);
      const loadRun = startLoadRun(w, 60);
      sh(w, [...HOLD, ...base()]);
      const r = sh(w, ["switch", v2, ...base([...at("00:54:45"), "--wait-idle", "40"])]);
      expect(r.status, r.stderr + r.stdout).toBe(0);
      expect(readResult(w.apps).state).toBe("switched");
      expect(live(w)).toBe("0.8.17-fork.2");
      expect(alive(loadRun)).toBe(true);
    });

    it("--wait-hold switches at the hold's end though a load run started during the wait, and leaves it running", async () => {
      const { w, bundle, base } = setup();
      const v2 = bundle("0.8.17-fork.2", "a".repeat(40));
      await ready(w, 2);
      sh(w, [...HOLD, ...base()]);
      // The load run starts about six seconds in, while the job waits for the hold's end.
      const loadRun = startLoadRun(w, 60, 6);
      const r = sh(w, [
        "switch",
        v2,
        "--wait-hold",
        ...base([...at("06:29:45"), "--wait-idle", "5"]),
      ]);
      expect(r.status, r.stderr + r.stdout).toBe(0);
      expect(readResult(w.apps).state).toBe("switched");
      expect(live(w)).toBe("0.8.17-fork.2");
      expect(alive(loadRun)).toBe(true);
    });

    it("--wait-hold switches at the hold's end while a load run from before the wait still runs", async () => {
      const { w, bundle, base } = setup();
      const v2 = bundle("0.8.17-fork.2", "a".repeat(40));
      await ready(w, 2);
      sh(w, [...HOLD, ...base()]);
      const loadRun = startLoadRun(w, 60);
      const r = sh(w, [
        "switch",
        v2,
        "--wait-hold",
        ...base([...at("06:29:45"), "--wait-idle", "10"]),
      ]);
      expect(r.status, r.stderr + r.stdout).toBe(0);
      expect(readResult(w.apps).state).toBe("switched");
      expect(alive(loadRun)).toBe(true);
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
