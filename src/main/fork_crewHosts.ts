import { userInfo } from "node:os";
import { HomeCrew } from "@core/crewHost/fork_homeCrew";
import { setHostedCrew } from "@core/crewHost/fork_hostedCrew";
import { hostJobs } from "@core/crewHost/fork_hostJob";
import { readCrewScript } from "@core/crewHost/fork_scriptedCrew";
import type { Core } from "@core/index";
import { appPathsFor } from "@core/paths";
import { runLabelOf } from "@shared/codeNames";
import { SETTING_PREFIXES, settingFrom } from "@shared/envSettings";
import { ownHostBuild } from "./fork_hostBuild";
import { shareKeptProfile } from "./host/fork_keptProfile";
import { workContext } from "./workContext";

/**
 * Starts the core with its Claude crew in crew hosts, in a development run that
 * asked for them (./fork_startCore.ts). What a host holds is known before the
 * core starts, which would otherwise end a turn still running there as one
 * this computer cut. As the core ends, an answer the hosts wait for is left to
 * the next start from its first moment on, and the links go last.
 */
export async function withCrewHosts(
  dataDir: string,
  startHome: () => Promise<Core>,
): Promise<Core> {
  const log = (line: string) => console.info(`[crew-hosts] ${line}`);
  // Asked as for an isolated folder, which sets up no job but on the launchctl a setting names.
  const work = workContext(dataDir);
  if (!work.serviceManager || !("launchctl" in work.serviceManager)) {
    // i18n-exempt: a line of the log, which developers read
    log("no crew host: this run was given no launchctl to start one with");
    return startHome();
  }
  shareKeptProfile(dataDir, true);
  const crew = await HomeCrew.start({
    paths: appPathsFor(dataDir),
    build: await ownHostBuild(),
    jobs: hostJobs({
      launchctl: work.serviceManager.launchctl,
      uid: process.getuid?.() ?? userInfo().uid,
      label: runLabelOf(work.place.flavor),
      launcher: work.launcher,
      env: { ...ownSettings(), ...work.backgroundEnv },
    }),
    script: await readCrewScript(settingFrom(process.env, "CREW_HOST_SCRIPT")),
    // i18n-exempt: a line of the log, which developers read
    superseded: (run) => log(`start ${run} of the app speaks to the crew hosts now`),
    log,
  });
  setHostedCrew(crew);
  // i18n-exempt: a line of the log, which developers read
  log(`this is start ${crew.run}`);
  const ended = async () => {
    await crew.close();
    setHostedCrew(undefined);
  };
  let core: Core;
  try {
    core = await startHome();
  } catch (error) {
    await ended();
    throw error;
  }
  crew.attach();
  return {
    ...core,
    dispose: async () => {
      crew.stopping();
      try {
        await core.dispose();
      } finally {
        await ended();
      }
    },
  };
}

/** Where a run works and as whom, which a test names apart from the person's own. */
const OWN_PLACES = new Set([
  "HOME",
  "USER",
  "LOGNAME",
  "PATH",
  "TMPDIR",
  "CLAUDE_CONFIG_DIR",
  "NODE_OPTIONS",
]);

/** Whose value may be a secret, which the job's file is no place for. */
const MAY_HOLD_A_SECRET = /TOKEN|KEY|SECRET|PASSWORD/;

/**
 * A development run's own settings and folders, which its crew reads in a host
 * as it reads them in the app: launchd hands a job none of them.
 */
function ownSettings(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined &&
        !MAY_HOLD_A_SECRET.test(entry[0]) &&
        (OWN_PLACES.has(entry[0]) ||
          SETTING_PREFIXES.some((prefix) => entry[0].startsWith(prefix))),
    ),
  );
}
