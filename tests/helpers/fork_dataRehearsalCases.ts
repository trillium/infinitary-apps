import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { DATABASE_VERSION, openDatabase } from "../../src/core/storage/db.ts";
import { KNOWLEDGE_SCHEMA_VERSION, KnowledgeStore } from "../../src/core/storage/knowledgeStore.ts";
import { runStatusCommand } from "../../src/main/runStatus.ts";
import {
  factsFile,
  jobBundle,
  launchctl,
  makeBundle,
  onMac,
  options,
  psFrom,
  RUN,
  readResult,
  ready,
  run,
  sh,
  startV1,
  treeDigest,
  WORK,
  type World,
  world,
} from "./fork_appSwitchWorld.ts";
import { scratchDir } from "./scratchDirs.ts";

// Intent (FORK-2153; the hot swap plan's step "Rehearse the data"): before scripts/app-switch.sh
// stops anything, the new build's own code opens and migrates a private copy of the record: the
// rehearsal copies firstmate.db with its write-ahead log, the knowledge collection and
// saved-data-format.json into a scratch folder, runs the build's open and migration on that copy
// and removes the folder, and a build that cannot ends refused with nothing stopped and the reason
// in result.json. The record itself is never opened by the build.
//
// Two groups. The switch's cases run it on the stand-in bundles of tests/helpers/fork_appSwitchWorld.ts,
// where a stand-in build answers the rehearsal with a script of its own. The script's own cases run
// scripts/fork_data-rehearsal.sh for real on a record a running app holds open, and the "build" is
// a stand-in program that hands the words it was started with to the case, which runs the build's
// own code (the status command) on them and answers with what that code said: everything but
// Electron's own start.
//
// All of them run in tests/app-switch.test.ts, which is on the Mac lane's list and makes the
// stand-ins they share with its own cases: they need a Mac's clones, stat and plutil.

/** A stand-in build's rehearsal: the database step fails, as the app's own mode says it. */
const CANNOT_MIGRATE = `#!/bin/bash
printf '%s\\n' '{"rehearsal":"failed","step":"database","detail":"no such column: tasks.pinned_at","ms":41}'
exit 1
`;

/** A stand-in build's rehearsal: it records what the copy held, writes into it as a migration does, and passes. */
const MIGRATES = `#!/bin/bash
(cd "$1" && find . -type f | sort) >"$0.saw"
cat "$1/firstmate.db-wal" >"$0.saw-log"
printf ' migrated' >>"$1/firstmate.db"
printf '%s\\n' '{"rehearsal":"passed","databaseFrom":3,"databaseTo":4,"knowledgeFrom":2,"knowledgeTo":2,"ms":57}'
`;

const script = resolve("scripts/fork_data-rehearsal.sh");

const STAND_IN_PROGRAM = `#!/bin/bash
here="$(dirname "$0")"
printf '%s\\n' "$@" >"$here/asked.tmp"
mv "$here/asked.tmp" "$here/asked"
while [[ ! -e "$here/answer.code" ]]; do sleep 0.05; done
cat "$here/answer"
exit "$(cat "$here/answer.code")"
`;

/** A bundle as the script reads one: its executable's name, its program, and its own source when it has the rehearsal. */
function standInBundle(options: { rehearses: boolean }) {
  const bundle = join(scratchDir("fork-rehearsal-bundle-"), "Infinitary-0.8.23+20261230.1506.app");
  const program = join(bundle, "Contents/MacOS");
  mkdirSync(program, { recursive: true });
  writeFileSync(
    join(bundle, "Contents/Info.plist"),
    '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>Infinitary</string></dict></plist>',
  );
  writeFileSync(join(program, "Infinitary"), STAND_IN_PROGRAM);
  chmodSync(join(program, "Infinitary"), 0o755);
  if (options.rehearses) {
    const source = join(bundle, "Contents/Resources/self-source/src/main");
    mkdirSync(source, { recursive: true });
    writeFileSync(join(source, "fork_rehearseData.ts"), "");
  }
  return { bundle, program };
}

/** A record one migration behind this build, held open as a running app holds it, with a write only its log has. */
function liveRecord() {
  const data = scratchDir("fork-rehearsal-data-");
  KnowledgeStore.open(join(data, "knowledge")).close();
  const live = openDatabase(data, DATABASE_VERSION - 1);
  live.pragma("wal_autocheckpoint = 0");
  live
    .prepare("INSERT INTO settings (key, value) VALUES (?, ?)")
    .run("written-to-the-log", '"yes"');
  return { data, live };
}

function contents(dir: string, under = ""): Record<string, string> {
  const found: Record<string, string> = {};
  for (const name of readdirSync(join(dir, under)).sort()) {
    const path = join(under, name);
    if (statSync(join(dir, path)).isDirectory()) Object.assign(found, contents(dir, path));
    else
      found[path] = createHash("sha256")
        .update(readFileSync(join(dir, path)))
        .digest("hex");
  }
  return found;
}

async function until(check: () => boolean, ms = 4_000) {
  const limit = Date.now() + ms;
  while (!check()) {
    if (Date.now() > limit) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 25));
  }
}

/** Runs the script on `data`; `build` is called with the words the bundle's program was started with. */
async function rehearse(
  data: string,
  options: { rehearses: boolean },
  build?: (words: string[]) => Promise<{ code: number; out: string }>,
) {
  const { bundle, program } = standInBundle(options);
  const scratch = join(scratchDir("fork-rehearsal-run-"), "data-rehearsal");
  const child = spawn(
    "bash",
    [script, "--bundle", bundle, "--data-dir", data, "--scratch", scratch],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  let said = "";
  child.stdout.on("data", (chunk: Buffer) => {
    said += chunk.toString("utf8");
  });
  const ended = new Promise<number | null>((done) => child.on("close", done));
  const asked = join(program, "asked");
  let words: string[] | undefined;
  if (build) {
    await until(() => existsSync(asked));
    words = readFileSync(asked, "utf8").trim().split("\n");
    const answer = await build(words);
    writeFileSync(join(program, "answer"), answer.out);
    writeFileSync(join(program, "answer.code"), String(answer.code));
  }
  return { status: await ended, said: said.trim(), scratch, words, started: existsSync(asked) };
}

/** The stand-in launchctl's answer for the run agent and the work agent: 0 for one still loaded. */
const loaded = (w: World) =>
  [RUN, WORK].map((label) => run(launchctl(w), ["print", `gui/501/${label}`]).status);

function switchCases(): void {
  describe.skipIf(!onMac)("scripts/app-switch.sh data rehearsal", () => {
    // The new build answers at once: these cases are about what happens before anything stops.
    const answers = ["--probe", "true"];
    const facts = (verdict: string) => ["--facts", factsFile(verdict, `saved data: ${verdict}`)];
    const scratchOf = (w: World) => join(dirname(String(readResult(w.apps).log)), "data-rehearsal");

    /** v1 running, and v2 installed beside it; with `rehearsal`, v2 is a build that has the rehearsal. */
    function setup(window: boolean, rehearsal?: string) {
      const w = world();
      const v2 = join(w.side, "Infinitary-0.8.17-fork.2.app");
      makeBundle(v2, "0.8.17-fork.2", rehearsal === undefined ? {} : { rehearsal });
      startV1(w, { window });
      return { w, v2, v1: join(w.apps, "Infinitary.app") };
    }

    function seedRecord(w: World) {
      writeFileSync(join(w.data, "firstmate.db"), "main database");
      writeFileSync(join(w.data, "firstmate.db-wal"), "write-ahead log");
      mkdirSync(join(w.data, "knowledge"), { recursive: true });
      writeFileSync(join(w.data, "knowledge/knowledge.db"), "knowledge database");
      writeFileSync(join(w.data, "saved-data-format.json"), '{"revision":1}');
    }

    it("refuses a build whose own code cannot migrate a copy of the record, with nothing stopped and the reason in result.json", async () => {
      const { w, v1, v2 } = setup(true, CANNOT_MIGRATE);
      seedRecord(w);
      await ready(w, 3);
      const running = psFrom(v1);
      const record = treeDigest(w.data);

      const r = sh(w, ["switch", v2, ...options(w, [...answers, ...facts("changes")])]);

      expect(r.status, r.stderr + r.stdout).toBe(2);
      const result = readResult(w.apps);
      expect(result.state).toBe("refused");
      expect(result.reason).toContain(
        "the new build could not open or migrate the database on a copy of the record: no such column: tasks.pinned_at",
      );
      expect(result.reason).toContain("nothing was stopped");
      // The window and both agents are the processes they were, still loaded, and both jobs still
      // start from v1's folder.
      expect(running).toHaveLength(3);
      expect(psFrom(v1)).toEqual(running);
      expect(loaded(w)).toEqual([0, 0]);
      expect([jobBundle(w, RUN), jobBundle(w, WORK)]).toEqual([v1, v1]);
      expect(treeDigest(w.data)).toBe(record);
      expect(result.dataBackup).toBe("");
      expect(existsSync(scratchOf(w))).toBe(false);
    });

    it("switches to a build whose own code migrates a copy holding the database with its log, the knowledge collection and the format marker, and removes the copy", () => {
      const { w, v2 } = setup(false, MIGRATES);
      seedRecord(w);
      const record = treeDigest(w.data);

      const r = sh(w, ["switch", v2, ...options(w, [...answers, ...facts("changes")])]);

      expect(r.status, r.stderr + r.stdout).toBe(0);
      const result = readResult(w.apps);
      expect(result.state).toBe("switched");
      expect(result.dataRehearsal).toMatch(
        /^passed in \d+\.\ds: .*the database went from 3 to 4 migrations and the knowledge collection stayed at 2 migrations$/,
      );
      // What the build was handed, as it recorded it beside its own program.
      const saw = join(v2, "Contents/MacOS/Infinitary.rehearse.saw");
      expect(readFileSync(saw, "utf8").trim().split("\n")).toEqual([
        "./firstmate.db",
        "./firstmate.db-wal",
        "./fork-data-rehearsal.json",
        "./knowledge/knowledge.db",
        "./saved-data-format.json",
      ]);
      expect(readFileSync(`${saw}-log`, "utf8")).toBe("write-ahead log");
      // Its write went into the copy alone: the record is as it was, and so is the copy the switch
      // still takes for a build that changes the saved data.
      expect(treeDigest(w.data)).toBe(record);
      expect(treeDigest(String(result.dataBackup))).toBe(record);
      expect(existsSync(scratchOf(w))).toBe(false);
      const log = readFileSync(String(result.log), "utf8");
      expect(log.indexOf("app-switch: data rehearsal: passed")).toBeGreaterThan(-1);
      expect(log.indexOf("app-switch: data rehearsal: passed")).toBeLessThan(
        log.indexOf("app-switch: stopped agent"),
      );
    });

    // Intent (direction d:fork-always-sign-and-install: "rolling back is the same switch the other
    // way"): the build a rollback returns to can predate the rehearsal, and is still switched to.
    it("switches to a build made before the rehearsal existed, and says it was not rehearsed", () => {
      const { w, v2 } = setup(false);

      const r = sh(w, ["switch", v2, ...options(w, [...answers, ...facts("same")])]);

      expect(r.status, r.stderr + r.stdout).toBe(0);
      expect(readResult(w.apps).state).toBe("switched");
      expect(readResult(w.apps).dataRehearsal).toBe(
        "not rehearsed: Infinitary-0.8.17-fork.2.app was built before the data rehearsal existed, so its own code cannot be asked",
      );
    });

    it("refuses a build whose rehearsal does not end within --rehearse-timeout, ends it and stops nothing", async () => {
      const { w, v1, v2 } = setup(false, "");
      await ready(w, 2);
      const running = psFrom(v1);

      const r = sh(w, [
        "switch",
        v2,
        "--rehearse-timeout",
        "2",
        ...options(w, [...answers, ...facts("same")]),
      ]);

      expect(r.status, r.stderr + r.stdout).toBe(2);
      expect(readResult(w.apps).state).toBe("refused");
      expect(readResult(w.apps).reason).toContain("did not finish within 2s and was ended");
      expect(running).toHaveLength(2);
      expect(psFrom(v1)).toEqual(running);
      expect(loaded(w)).toEqual([0, 0]);
      expect(psFrom(v2)).toEqual([]);
      expect(existsSync(scratchOf(w))).toBe(false);
    });
  });
}

/** Registers both groups; tests/app-switch.test.ts calls it once, after it asks for the stand-ins. */
export function dataRehearsalCases(): void {
  switchCases();
  describe.skipIf(!onMac)("scripts/fork_data-rehearsal.sh", () => {
    it("hands the build a copy that holds the log's writes, has it migrated there, and leaves the record as it was and no scratch folder", async () => {
      const { data, live } = liveRecord();
      const before = contents(data);
      try {
        let seen: { profile: string; inTheLog: unknown; names: string[] } | undefined;

        const run = await rehearse(data, { rehearses: true }, async (words) => {
          const [profile = "", ...status] = words;
          const copy = status.at(-1) ?? "";
          // The build's own code, as `<app> status --fork-rehearse-data <copy>` reaches it.
          const answer = await runStatusCommand(
            status.slice(1),
            profile.replace(/^--user-data-dir=/, ""),
          );
          const migrated = new Database(join(copy, "firstmate.db"), { readonly: true });
          seen = {
            profile,
            inTheLog: migrated
              .prepare("SELECT value FROM settings WHERE key = ?")
              .pluck()
              .get("written-to-the-log"),
            names: readdirSync(copy)
              .filter((name) => !/-(wal|shm)$/.test(name))
              .sort(),
          };
          migrated.close();
          return answer;
        });

        const scratch = realpathSync(join(run.scratch, ".."));
        expect(run.words).toEqual([
          `--user-data-dir=${scratch}/data-rehearsal/profile`,
          "status",
          "--fork-rehearse-data",
          `${scratch}/data-rehearsal/copy`,
        ]);
        expect(seen).toEqual({
          profile: `--user-data-dir=${scratch}/data-rehearsal/profile`,
          inTheLog: '"yes"',
          names: [
            "firstmate.db",
            "fork-data-rehearsal.json",
            "knowledge",
            "saved-data-format.json",
          ],
        });
        expect(run.said).toMatch(
          new RegExp(
            `^passed in \\d+\\.\\ds: the new build opened and migrated a copy of the record; the database went from ${DATABASE_VERSION - 1} to ${DATABASE_VERSION} migrations and the knowledge collection stayed at ${KNOWLEDGE_SCHEMA_VERSION} migrations$`,
          ),
        );
        expect(run.status).toBe(0);
        expect(existsSync(run.scratch)).toBe(false);
        expect(contents(data)).toEqual(before);
        expect(live.prepare("SELECT MAX(version) FROM schema_migrations").pluck().get()).toBe(
          DATABASE_VERSION - 1,
        );
      } finally {
        live.close();
      }
    });

    it("says why, with exit status 1, when the build's own code cannot migrate the copy, and still removes the folder", async () => {
      const { data, live } = liveRecord();
      // Stands for a migration this record makes fail: the pending one cannot be recorded.
      live.exec(
        "CREATE TRIGGER refuse_migration BEFORE INSERT ON schema_migrations BEGIN SELECT RAISE(ABORT, 'this record cannot take the migration'); END",
      );
      try {
        const run = await rehearse(data, { rehearses: true }, (words) =>
          runStatusCommand(words.slice(2), words[0] ?? ""),
        );

        expect(run.said).toMatch(
          /^failed after \d+\.\ds: the new build could not open or migrate the database on a copy of the record: this record cannot take the migration$/,
        );
        expect(run.status).toBe(1);
        expect(existsSync(run.scratch)).toBe(false);
      } finally {
        live.close();
      }
    });

    it("never starts a build made before the rehearsal existed, and makes no scratch folder for it", async () => {
      const { data, live } = liveRecord();
      try {
        const run = await rehearse(data, { rehearses: false });

        expect(run.status).toBe(3);
        expect(run.said).toBe(
          "not rehearsed: Infinitary-0.8.23+20261230.1506.app was built before the data rehearsal existed, so its own code cannot be asked",
        );
        expect(run.started).toBe(false);
        expect(existsSync(run.scratch)).toBe(false);
      } finally {
        live.close();
      }
    });
  });
}
