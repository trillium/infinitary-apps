import { scratchDir } from "../helpers/scratchDirs";
import { type ServiceManagerStandIn, serviceManagerStandIn } from "./serviceManagerStandIn";

/**
 * A journey's app with its Claude crew in crew hosts
 * (docs/helper/fork_crew-host.md): the development switch, and the stand-in for
 * this account's launchd that really runs each host. A whole run of the
 * existing crew journeys turns it on with `INFINITARY_E2E_CREW_HOST=1`, which
 * is how they are read to pass both ways.
 */
export type CrewHostRun = { env: Record<string, string>; manager: ServiceManagerStandIn };

const settings = (manager: ServiceManagerStandIn): Record<string, string> => ({
  ...manager.env,
  INFINITARY_CREW_HOST: "1",
});

export function crewHostRun(): CrewHostRun {
  const manager = serviceManagerStandIn(scratchDir("infinitary-crew-host-manager-home-"));
  return { env: settings(manager), manager };
}

/** One per data folder, whose next launch finds the hosts its last one left. */
const everyLaunch = new Map<string, CrewHostRun>();

/** The same for a launch that names no launchd of its own, in a run that asked for hosts everywhere. */
export function crewHostEverywhere(
  userDataDir: string,
  launch: { packaged?: unknown; env?: Record<string, string | undefined> | undefined },
): Record<string, string> {
  if (process.env.INFINITARY_E2E_CREW_HOST !== "1" || process.platform !== "darwin") return {};
  if (launch.packaged || launch.env?.INFINITARY_LAUNCHCTL !== undefined) return {};
  let run = everyLaunch.get(userDataDir);
  if (!run) {
    if (everyLaunch.size === 0)
      process.on("exit", () => {
        for (const { manager } of everyLaunch.values())
          try {
            manager.stopAll();
          } catch (error) {
            console.error("[crew-hosts] a crew host outlived its journeys:", error);
          }
      });
    run = crewHostRun();
    everyLaunch.set(userDataDir, run);
  }
  return run.env;
}
