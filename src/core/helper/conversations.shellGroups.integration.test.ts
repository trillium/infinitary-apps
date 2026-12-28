import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
import { readShellGroups, SHELL_GROUPS_FILE } from "@core/placed/shellGroups";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { withCrewShell } from "../claude/claudeCrewShell";
import { configureSettingsPath, resetLoginPathForTests, withTaskShell } from "../hostEnv";
import { startConversations } from "./conversations";
import { PlacedTasks } from "./placedTasks";
import { startWorkLocalYes } from "./workLocalYes";

/**
 * A computer that runs work keeps its crewmates' shell groups where the
 * window app there reads them (docs/connection.md, "The window's own door"):
 * a shell the run's own parts start appears in the file, after it ended, and
 * leaves it when its task closes. The run also hands its conversations the
 * groups its yes door refuses (`startWorkLocalYes`), which must hear each
 * shell too and never take the file's place (FORK-1694).
 */
const closes: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const close of closes.splice(0).reverse()) await close();
  vi.unstubAllEnvs();
  resetLoginPathForTests();
});

/** The work run's conversations, started with what `startHelper` gives them for its shells. */
async function workRun() {
  const dataDir = scratchDir("infinitary-work-run-");
  // Nothing here reads the person's login shell or Claude folder.
  vi.stubEnv("HOME", dataDir);
  vi.stubEnv("CFFIXED_USER_HOME", dataDir);
  vi.stubEnv("CLAUDE_CONFIG_DIR", join(dataDir, ".claude"));
  configureSettingsPath([]);
  const localYes = startWorkLocalYes({
    dataDir,
    required: () => false,
    home: () => ({ deviceId: "home-key", name: "Office Mac" }),
    version: undefined,
    log: () => {},
  });
  closes.push(localYes.stop);
  const tasks = new PlacedTasks(dataDir);
  const parts = await startConversations({
    dataDir,
    tasks,
    shellGroups: localYes.shellGroups,
    browser: {
      spawner: {
        spawn: () => {
          throw new Error("no task command runs here");
        },
      },
      binDir: resolve("resources/axi-bin"),
      version: "0.0.0-test",
    },
    tell: () => Promise.reject(new Error("no first mate here")),
    ask: () => Promise.reject(new Error("no first mate here")),
    belowUi: false,
    log: () => {},
  });
  closes.push(() => parts.close());
  return {
    dataDir,
    parts,
    /** The group as the window's door reads it, afresh at each request. */
    forWindow: (group: number) => readShellGroups(join(dataDir, SHELL_GROUPS_FILE))(group),
    forYes: (group: number) => localYes.shellGroups.of(group),
    closeTask: (task: string) => tasks.saveState(task, { turn: 0, seq: 0, kept: 0, closed: true }),
  };
}

describe("the shell groups a work run keeps", () => {
  it("keeps the group of a shell the run started after it ended, and drops it when its task closes", async () => {
    const run = await workRun();
    expect(run.forWindow(1)).toBeUndefined();

    const outcome = await run.parts.jobs?.run({
      ownerId: "task-1",
      command: "echo $$",
      cwd: run.dataDir,
    });
    expect(outcome?.kind).toBe("done");
    const group = Number((outcome as { output: string }).output.trim());
    expect(Number.isInteger(group)).toBe(true);
    expect(run.forWindow(group)).toMatchObject({ owner: "task-1", shellEnded: true });
    expect(run.forYes(group)).toMatchObject({ owner: "task-1", shellEnded: true });

    run.closeTask("task-1");
    expect(run.forWindow(group)).toBeUndefined();
    // The yes door still refuses what a closed task left running, until this run ends.
    expect(run.forYes(group)).toMatchObject({ owner: "task-1" });
  });

  it("keeps the group of a shell a Claude crewmate's client started, and drops it when its task closes", async () => {
    const run = await workRun();
    const shell = run.parts.browsers?.grant("task-2", { browser: false }).shell;
    // zsh given no HOME takes the account's own and runs its ~/.zshenv.
    const own = { PATH: process.env.PATH ?? "", HOME: run.dataDir };
    const env = withCrewShell(withTaskShell(own, shell), shell);
    const { CLAUDE_CODE_SHELL: clientShell, CLAUDE_CODE_SHELL_PREFIX: prefix } = env;
    if (!clientShell || !prefix) throw new Error("the grant gave its client no crew shell");
    // As the client runs a command: a shell leading a group of its own runs the prefix.
    const child = spawn(clientShell, ["-c", `'${prefix}' true`], {
      cwd: run.dataDir,
      env,
      detached: true,
      stdio: "ignore",
    });
    const group = child.pid ?? 0;
    expect(await new Promise((done) => child.on("exit", done))).toBe(0);
    expect(run.forWindow(group)).toMatchObject({ owner: "task-2" });
    expect(run.forYes(group)).toMatchObject({ owner: "task-2" });

    run.closeTask("task-2");
    expect(run.forWindow(group)).toBeUndefined();
    expect(run.forYes(group)).toMatchObject({ owner: "task-2" });
  });
});
