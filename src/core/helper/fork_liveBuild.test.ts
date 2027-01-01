import { mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { liveBuildLauncher, liveBuildLink, startsLiveBuild } from "./fork_liveBuild";
import {
  loginAgentFile,
  type RunAgentContext,
  sessionAgentFile,
  setRunAgentAtLogin,
  startRunAgent,
} from "./runAgent";

// Intent (the hot swap plan's part "Switch builds by folder, never by rename", its sixth point, and
// FORK-406): each build keeps a folder of its own and scripts/app-switch.sh alone chooses which one
// runs, so a window opened from an older build's folder must not point the run agent back at that
// older build when it starts the run itself. The live build is read by the rule that script's
// `live` owns: the build launchd starts a job from, before the link the last switch left.

/** A Mac's work folder as the switch leaves it: the first build in app/, later ones in app-side/. */
function home() {
  // As the disk resolves it: the launcher names the live build by its real folder.
  const dataDir = realpathSync(scratchDir("infinitary-live-build-"));
  const program = (bundle: string) => {
    const executable = join(dataDir, "work", bundle, "Contents", "MacOS", "Infinitary");
    mkdirSync(dirname(executable), { recursive: true });
    writeFileSync(executable, "");
    return executable;
  };
  const older = program("app/Infinitary.app");
  const newer = program("app-side/Infinitary-0.8.23+20261230.1506.app");
  const pointAt = (executable: string) => {
    const link = liveBuildLink(dataDir);
    mkdirSync(dirname(link), { recursive: true });
    rmSync(link, { force: true });
    symlinkSync(join(executable, "..", "..", ".."), link);
  };
  return { dataDir, older, newer, pointAt };
}

/** launchd with no job loaded. */
const none = async () => [];

describe("the launcher a window gives the run it starts", () => {
  it("is the live build's program when the window is an older build's", async () => {
    const { dataDir, older, newer, pointAt } = home();
    pointAt(newer);
    expect(
      await liveBuildLauncher({ executable: older, args: [] }, dataDir, none, "darwin"),
    ).toEqual({ executable: newer, args: [] });
  });

  it("goes back with a rollback: the newer build's window then starts the older, live one", async () => {
    const { dataDir, older, newer, pointAt } = home();
    pointAt(older);
    const launcher = await liveBuildLauncher(
      { executable: newer, args: [] },
      dataDir,
      none,
      "darwin",
    );
    expect(launcher.executable).toBe(older);
  });

  it("stays the window's own program where no switch has run, asking launchd nothing, and where it is the live build", async () => {
    const { dataDir, older, newer, pointAt } = home();
    const own = { executable: older, args: [] };
    let asked = 0;
    const counted = async () => {
      asked += 1;
      return [newer];
    };
    expect(await liveBuildLauncher(own, dataDir, counted, "darwin")).toBe(own);
    expect(asked).toBe(0);
    pointAt(older);
    expect(await liveBuildLauncher(own, dataDir, none, "darwin")).toBe(own);
    // A link whose build was taken away names nothing to start.
    pointAt(newer);
    rmSync(join(dataDir, "work", "app-side"), { recursive: true });
    expect(await liveBuildLauncher(own, dataDir, none, "darwin")).toBe(own);
  });

  it("takes the build launchd starts a job from before the link, which the app's own update of a computer that runs work leaves behind", async () => {
    const { dataDir, older, newer, pointAt } = home();
    // The link still names the side build; the work job now starts from Infinitary.app in the app folder.
    pointAt(newer);
    const own = { executable: older, args: [] };
    expect(await liveBuildLauncher(own, dataDir, async () => [older], "darwin")).toBe(own);
    // The first job that starts a kept build decides: a program that is no kept build's is passed over.
    const elsewhere = "/Applications/Infinitary.app/Contents/MacOS/Infinitary";
    const fromNewer = { executable: newer, args: [] };
    expect(
      (await liveBuildLauncher(fromNewer, dataDir, async () => [elsewhere, older], "darwin"))
        .executable,
    ).toBe(older);
    expect(await liveBuildLauncher(own, dataDir, async () => [elsewhere], "darwin")).toEqual({
      executable: newer,
      args: [],
    });
  });

  it("stays the window's own for a run from source, which carries its checkout, and off a Mac", async () => {
    const { dataDir, older, newer, pointAt } = home();
    pointAt(newer);
    const source = { executable: older, args: ["/Users/dev/infinitary-apps"] };
    expect(await liveBuildLauncher(source, dataDir, none, "darwin")).toBe(source);
    const own = { executable: older, args: [] };
    expect(await liveBuildLauncher(own, dataDir, none, "linux")).toBe(own);
  });
});

describe("a window that starts the run on a Mac the switch runs", () => {
  const LABEL = "com.getinfinitary.infinitary.run";
  const WORK = "com.getinfinitary.infinitary.work";

  /** The window's starter as `commandStarter` builds it, on launchd as it answers `print`. */
  function windowOf(executable: string, dataDir: string, workProgram?: string) {
    const context: RunAgentContext = {
      label: LABEL,
      dataDir,
      homeDir: scratchDir("infinitary-live-build-home-"),
      uid: 502,
      unitsDir: "/nowhere",
      launcher: { executable, args: [] },
      env: {},
      proxy: {},
      launchctl: async (args) => {
        if (args[0] !== "print") return { ok: true, output: "" };
        // A job it took and started, and the work job where this Mac runs work.
        if (args[1] === `gui/502/${LABEL}`)
          return {
            ok: true,
            output: `${LABEL} = {\n\tstate = running\n\truns = 1\n\tpid = 4242\n}\n`,
          };
        if (args[1] === `gui/502/${WORK}` && workProgram)
          return { ok: true, output: `${WORK} = {\n\tprogram = ${workProgram}\n}\n` };
        return { ok: false, output: "Could not find service" };
      },
    };
    const starter = startsLiveBuild(
      context,
      "release",
      {
        start: async () => (await startRunAgent(context)) === "running",
        atLogin: {
          get: () => false,
          set: (enabled: boolean) => setRunAgentAtLogin(context, enabled),
        },
      },
      "darwin",
    );
    return { context, starter };
  }

  /** The program the agent's file starts: the first entry of its ProgramArguments. */
  function programIn(file: string): string | undefined {
    return /<key>ProgramArguments<\/key>\s*<array>\s*<string>([^<]*)<\/string>/.exec(
      readFileSync(file, "utf8"),
    )?.[1];
  }

  it("writes the live build's program into the agent's file from an older build's window", async () => {
    const { dataDir, older, newer, pointAt } = home();
    pointAt(newer);
    const { context, starter } = windowOf(older, dataDir);
    expect(await starter.start()).toBe(true);
    expect(programIn(sessionAgentFile(context))).toBe(newer);
  });

  it("reads the live build at each start, so a switch made while the window is open counts", async () => {
    const { dataDir, older, newer, pointAt } = home();
    pointAt(older);
    const { context, starter } = windowOf(older, dataDir);
    expect(await starter.start()).toBe(true);
    expect(programIn(sessionAgentFile(context))).toBe(older);
    pointAt(newer);
    expect(await starter.start()).toBe(true);
    expect(programIn(sessionAgentFile(context))).toBe(newer);
  });

  it("writes the live build's program into the login file when Start at login is turned on from an older build's window", async () => {
    const { dataDir, older, newer, pointAt } = home();
    pointAt(newer);
    const { context, starter } = windowOf(older, dataDir);
    await starter.atLogin.set(true);
    expect(programIn(loginAgentFile(context))).toBe(newer);
  });

  it("writes the window's own program where the work job starts from its build, though the link names another", async () => {
    const { dataDir, older, newer, pointAt } = home();
    pointAt(newer);
    const { context, starter } = windowOf(older, dataDir, older);
    expect(await starter.start()).toBe(true);
    expect(programIn(sessionAgentFile(context))).toBe(older);
  });

  it("writes the window's own program where no switch has run", async () => {
    const { dataDir, older } = home();
    const { context, starter } = windowOf(older, dataDir);
    expect(await starter.start()).toBe(true);
    expect(programIn(sessionAgentFile(context))).toBe(older);
  });
});
