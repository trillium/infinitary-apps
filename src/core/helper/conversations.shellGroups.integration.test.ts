import { join } from "node:path";
import { readShellGroups, SHELL_GROUPS_FILE } from "@core/placed/shellGroups";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { configureSettingsPath, resetLoginPathForTests } from "../hostEnv";
import { startConversations } from "./conversations";
import { PlacedTasks } from "./placedTasks";

/**
 * A computer that runs work keeps its crewmates' shell groups where the
 * window app there reads them (docs/connection.md, "The window's own door"):
 * a shell the run's own parts start appears in the file, after it ended, and
 * leaves it when its task closes.
 */
let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
  vi.unstubAllEnvs();
  resetLoginPathForTests();
});

describe("the shell groups a work run keeps", () => {
  it("keeps the group of a shell the run started after it ended, and drops it when its task closes", async () => {
    const dataDir = scratchDir("infinitary-work-run-");
    // Nothing here reads the person's login shell or Claude folder.
    vi.stubEnv("HOME", dataDir);
    vi.stubEnv("CFFIXED_USER_HOME", dataDir);
    vi.stubEnv("CLAUDE_CONFIG_DIR", join(dataDir, ".claude"));
    configureSettingsPath([]);
    const tasks = new PlacedTasks(dataDir);
    const parts = await startConversations({
      dataDir,
      tasks,
      ask: () => Promise.reject(new Error("no first mate here")),
      belowUi: false,
      log: () => {},
    });
    close = () => parts.close();
    const file = join(dataDir, SHELL_GROUPS_FILE);
    expect(readShellGroups(file)(1)).toBeUndefined();

    const outcome = await parts.jobs?.run({
      ownerId: "task-1",
      command: "echo $$",
      cwd: dataDir,
    });
    expect(outcome?.kind).toBe("done");
    const group = Number((outcome as { output: string }).output.trim());
    expect(Number.isInteger(group)).toBe(true);
    expect(readShellGroups(file)(group)).toMatchObject({ owner: "task-1", shellEnded: true });

    tasks.saveState("task-1", { turn: 0, seq: 0, kept: 0, closed: true });
    expect(readShellGroups(file)(group)).toBeUndefined();
  });
});
