import { userInfo } from "node:os";
import { CrewHosts } from "@core/crewHost/fork_crewHosts";
import { hostJobs } from "@core/crewHost/fork_hostJob";
import { playScript, readCrewScript, scriptedCrew } from "@core/crewHost/fork_scriptedCrew";
import type { AppPaths } from "@core/paths";
import { runLabelOf } from "@shared/codeNames";
import { settingFrom } from "@shared/envSettings";
import { app } from "electron";
import { ownHostBuild } from "./fork_hostBuild";
import { errorText } from "./processErrors";
import { workContext } from "./workContext";

/**
 * The app's side of its crew hosts in a development run that asked for them
 * (./fork_startCore.ts): it takes this start's run number, greets every host
 * that lives and plays the scripted conversation a second setting names, the
 * only kind a host holds. Quitting lets go of the links alone.
 */
export async function followCrewHosts(paths: AppPaths): Promise<void> {
  const log = (line: string) => console.info(`[crew-hosts] ${line}`);
  // Asked as for an isolated folder, which sets up no job but on the launchctl a setting names.
  const work = workContext(paths.userData);
  if (!work.serviceManager || !("launchctl" in work.serviceManager)) {
    // i18n-exempt: a line of the log, which developers read
    log("no crew host: this run was given no launchctl to start one with");
    return;
  }
  const script = await readCrewScript(settingFrom(process.env, "CREW_HOST_SCRIPT"));
  const hosts: CrewHosts = await CrewHosts.start({
    dataDir: paths.userData,
    paths,
    build: await ownHostBuild(),
    jobs: hostJobs({
      launchctl: work.serviceManager.launchctl,
      uid: process.getuid?.() ?? userInfo().uid,
      label: runLabelOf(work.place.flavor),
      launcher: work.launcher,
      env: work.backgroundEnv,
    }),
    ...scriptedCrew(script, () => hosts.run),
    // i18n-exempt: a line of the log, which developers read
    superseded: (run) => log(`start ${run} of the app speaks to the crew hosts now`),
    now: Date.now,
    log,
  });
  // i18n-exempt: a line of the log, which developers read
  log(`this is start ${hosts.run}`);
  app.once("will-quit", () => void hosts.close());
  if (script)
    void hosts
      .greeted()
      .then(() => playScript(script, hosts))
      // i18n-exempt: a line of the log, which developers read
      .catch((error: unknown) => log(`the scripted conversation stopped: ${errorText(error)}`));
}
