import { access, realpath } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { workLabels } from "@shared/codeNames";
import type { BuildFlavor } from "@shared/userDataFolders";
import { hostPlatform } from "../platform";
import type { RunAgentContext } from "./runAgent";
import type { Launcher } from "./serviceLifecycle";

/** Where the fork's switch keeps a link to the folder of the build it made live. */
export function liveBuildLink(dataDir: string): string {
  return join(dataDir, "work", "app", ".switch", "live");
}

/** The build a program is the main program of, when that build is kept in the app or side folder. */
async function keptBuildOf(program: string, dataDir: string): Promise<string | undefined> {
  const bundle = /^(.+\.app)\/Contents\/MacOS\/[^/]+$/.exec(program)?.[1];
  if (!bundle) return undefined;
  try {
    const real = await realpath(bundle);
    for (const folder of ["app", "app-side"]) {
      const kept = await realpath(join(dataDir, "work", folder)).catch(() => undefined);
      if (kept === dirname(real)) return real;
    }
  } catch {
    // A program whose build is gone names no build.
  }
  return undefined;
}

/**
 * The folder of the live build on a Mac the fork's switch has run, by the
 * rule `scripts/app-switch.sh live` owns (docs/rebuild.md, "Which build is
 * live"): the build launchd starts the first of `programs` from that is a
 * kept build's main program, else the build the switch's link names. None
 * where no switch has run, so launchd is asked nothing there.
 *
 * launchd comes before the link because the app writes a job's file without
 * the switch: after its home updated a computer that runs work, the link
 * still names the build before that update.
 */
export async function liveBuild(
  dataDir: string,
  programs: () => Promise<readonly string[]>,
): Promise<string | undefined> {
  let linked: string;
  try {
    linked = await realpath(liveBuildLink(dataDir));
  } catch {
    return undefined;
  }
  for (const program of await programs()) {
    const build = await keptBuildOf(program, dataDir);
    if (build) return build;
  }
  return linked;
}

/**
 * The launcher a window gives the run it starts: the live build's own
 * program, when this window is another build's.
 *
 * A window writes the run agent's file anew at each start it makes, naming
 * the program it is (docs/run.md, "The window starts it"). The fork keeps
 * every build in a folder of its own and only `scripts/app-switch.sh` chooses
 * which one runs, so a window opened from an older build's folder would
 * otherwise point the agent back at that older build the moment it found no
 * run going.
 *
 * It stays this window's own program wherever no switch has run, where the
 * live build is gone or is this one, for a run from source, whose launcher
 * carries its checkout, and off a Mac.
 */
export async function liveBuildLauncher(
  own: Launcher,
  dataDir: string,
  programs: () => Promise<readonly string[]>,
  platform: string = hostPlatform(),
): Promise<Launcher> {
  if (platform !== "darwin" || own.args.length > 0) return own;
  try {
    const live = await liveBuild(dataDir, programs);
    if (!live) return own;
    const executable = join(live, "Contents", "MacOS", basename(own.executable));
    // Both as the disk resolves them, so a linked folder on the way never reads as another build.
    if (executable === (await realpath(own.executable))) return own;
    await access(executable);
    return { ...own, executable };
  } catch {
    return own;
  }
}

/** The program launchd starts each loaded job from: the run's, then the work's. */
async function startedPrograms(context: RunAgentContext, flavor: BuildFlavor): Promise<string[]> {
  if (!("launchctl" in context)) return [];
  const programs: string[] = [];
  for (const label of [context.label, ...workLabels(flavor)]) {
    const answer = await context.launchctl(["print", `gui/${context.uid}/${label}`]);
    const program = answer.ok ? /^\s*program = (.+)$/m.exec(answer.output)?.[1] : undefined;
    if (program) programs.push(program);
  }
  return programs;
}

type Starter = {
  start: () => Promise<boolean>;
  atLogin: { get: () => boolean; set: (enabled: boolean) => void | Promise<void> };
};

/**
 * A window's run starter that names the live build's program in the run
 * agent's file. The live build is read before each of the two calls that
 * write that file, a start and a change of Start at login, since a switch
 * can run while the window is open.
 */
export function startsLiveBuild<S extends Starter>(
  context: RunAgentContext,
  flavor: BuildFlavor,
  starter: S,
  platform: string = hostPlatform(),
): S {
  const own = context.launcher;
  const point = async () => {
    context.launcher = await liveBuildLauncher(
      own,
      context.dataDir,
      () => startedPrograms(context, flavor),
      platform,
    );
  };
  return {
    ...starter,
    start: async () => {
      await point();
      return starter.start();
    },
    atLogin: {
      ...starter.atLogin,
      set: async (enabled: boolean) => {
        await point();
        await starter.atLogin.set(enabled);
      },
    },
  };
}
