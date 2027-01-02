import { cpSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import {
  buildNamed,
  crewHostWorld,
  everyWord,
  TASK,
} from "../../../tests/helpers/fork_crewHostWorld";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { bootedAt } from "../helper/lock";
import { crewmatePlacedDir } from "../paths";
import { hostSideOf } from "./fork_hostedTasks";
import { claimTask, readHolder, type TaskHolder, unclaimTask } from "./fork_taskHolder";

/**
 * One holder per task, and what becomes of a conversation whose holder is gone
 * (the fork's difference map, 2026-12-30, rows 28 and 36: "A host opens a task
 * only when the file is absent or names a process that is gone", and "the
 * conversation reopens as a new stay, so no event number is used twice").
 */

vi.setConfig({ testTimeout: 15_000 });

const worlds: ReturnType<typeof crewHostWorld>[] = [];
const world = (...args: Parameters<typeof crewHostWorld>) => {
  const made = crewHostWorld(...args);
  worlds.push(made);
  return made;
};
afterEach(async () => {
  for (const each of worlds.splice(0)) await each.end();
});

/** Past the highest process number macOS and Linux give out, so no process has it. */
const GONE_PID = 2 ** 22 + 1;

/**
 * The folder as a host that crashed mid-turn leaves it: copied while the turn
 * runs, its process gone.
 */
async function crashedMidTurn(): Promise<{ dataDir: string; id: string }> {
  const crew = world({ turn: { words: 2_000, everyMs: 5 } });
  const app = await crew.startApp();
  void crew.play(app);
  await expect.poll(() => crew.words(app.run).length).toBeGreaterThan(20);
  const dataDir = scratchDir("infinitary-crew-host-crashed-");
  cpSync(crew.dataDir, dataDir, { recursive: true });
  const [id = ""] = await crew.hostIds();
  // Gone for the copy too, whose door names the one this host answers at.
  await crew.end();
  writeFileSync(join(dataDir, "hosts", id, "running.lock"), `${GONE_PID}\n`);
  const note = join(dataDir, "hosts", id, "host.json");
  const holder = join(hostSideOf(join(dataDir, "crewmates"), TASK), "holder");
  for (const file of [note, holder])
    writeFileSync(
      file,
      JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), pid: GONE_PID }),
    );
  return { dataDir, id };
}

test("a task goes from one holder to the next only once the first is gone or let it go", async () => {
  const root = scratchDir("infinitary-task-holder-");
  const one = { host: "one", pid: 41, startedAt: "2026-12-30T10:00:00.000Z" };
  const two = { host: "two", pid: 42, startedAt: "2026-12-30T10:05:00.000Z" };
  const living =
    (...holders: TaskHolder[]) =>
    async (by: TaskHolder) =>
      holders.some((each) => each.pid === by.pid);

  expect(await claimTask(root, one, living())).toEqual({ claimed: true, left: false });
  expect(await claimTask(root, two, living(one))).toEqual({ claimed: false, by: one });
  // Its process is gone without letting go: what it ran was cut.
  expect(await claimTask(root, two, living())).toEqual({ claimed: true, left: true });
  await unclaimTask(root, one);
  expect(await readHolder(root)).toEqual(two);
  await unclaimTask(root, two);
  expect(await claimTask(root, one, living(two))).toEqual({ claimed: true, left: false });
});

test.each([
  ["its job starts it again", true],
  ["it is gone for good and the newest host takes the task", false],
])("the turn a crashed host was running ends once, as cut, where %s", async (_where, restarts) => {
  const { dataDir, id } = await crashedMidTurn();
  const crew = world({ dataDir, startMs: 1_000, turn: { words: 3, everyMs: 0 } });
  if (restarts) await crew.startHost(id, buildNamed("one"));
  const app = await crew.startApp(buildNamed(restarts ? "one" : "two"));
  const session = await crew.open(app);
  const ends: unknown[] = [];
  session.subscribe((event) => {
    if (event.type === "continuation_ended") ends.push(event);
  });
  await expect.poll(() => ends).toEqual([expect.objectContaining({ cut: true, unexpected: true })]);

  await session.prompt(JSON.stringify(crew.script.turn));
  expect(ends).toHaveLength(1);
});

test("a conversation last written before this computer started begins a new stay, numbered from 1", async () => {
  const crew = world({ turn: { words: 20, everyMs: 0 } });
  const side = hostSideOf(crew.paths.crewmatesDir, TASK);
  /** The computer starts again: what was written last is from before it did, and `lost` files come back empty. */
  const startAgain = async (...lost: string[]) => {
    const hosts = (await crew.hostIds()).map((id) => join(crew.dataDir, "hosts", id, "host.json"));
    await crew.end();
    for (const file of lost) writeFileSync(file, "");
    const before = (bootedAt() - 60_000) / 1000;
    for (const file of [join(side, "state.json"), ...hosts]) utimesSync(file, before, before);
  };
  const first = await crew.startApp();
  await crew.play(first);

  for (const stay of [2, 3]) {
    await (stay === 2
      ? startAgain()
      : startAgain(join(side, "state.json"), join(crewmatePlacedDir(crew.paths, TASK), "stay")));
    const app = await crew.startApp();
    const session = await crew.open(app);
    const spoken: string[] = [];
    session.subscribe((event) => {
      if (event.type === "assistant_delta") spoken.push(event.text);
    });
    await session.prompt(JSON.stringify({ words: 5, everyMs: 0 }));
    expect(spoken.join("")).toBe(everyWord(5));
    const state = JSON.parse(readFileSync(join(side, "state.json"), "utf8"));
    // A turn of 5 words numbers under 20 events; going on from the first stay it would be past 20.
    expect(state).toMatchObject({ stay, turn: 1 });
    expect(state.seq).toBeLessThan(20);
  }
});

/**
 * The goal of the plan's part 6, from part 5's own report: "tell a crewmate
 * when a late claim cut its background jobs".
 */
test("a job a crashed host was running is told to its crewmate as cut, once, by the host that takes the task", async () => {
  const { dataDir } = await crashedMidTurn();
  const side = hostSideOf(join(dataDir, "crewmates"), TASK);
  const suite = { id: "job_suite0001", command: "pnpm test", startedAt: Date.now() - 5_000 };
  writeFileSync(join(side, "jobs.json"), JSON.stringify([suite]));

  const crew = world({ dataDir, startMs: 1_000, turn: { words: 3, everyMs: 0 } });
  const app = await crew.startApp(buildNamed("two"));
  await crew.play(app);
  const ended = () => crew.heard().filter((line) => "jobEnded" in line);
  await expect
    .poll(ended)
    .toEqual([{ run: app.run, jobEnded: suite.id, interrupted: expect.any(String) }]);

  await app.close();
  const next = await crew.startApp(buildNamed("two"));
  await (await crew.open(next)).prompt(JSON.stringify({ words: 1, everyMs: 0 }));
  expect(ended()).toHaveLength(1);
});
