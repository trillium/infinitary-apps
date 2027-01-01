import { realpath, rm } from "node:fs/promises";
import {
  type Agent,
  agentPlist,
  type Launchctl,
  type Launcher,
  launchdLifecycle,
} from "../helper/serviceLifecycle";
import { hostPlaces } from "./fork_hostFolder";

/**
 * A crew host's own launchd job (docs/helper/fork_crew-host.md): apart from
 * the app's, under a label of its own, so stopping or booting out the app's
 * leaves it running. Its file stays in the host's folder, never in
 * `~/Library/LaunchAgents`: a host holds this session's conversations, and a
 * login after a restart finds none left to hold.
 */

/** The words that start the app as a crew host, before its folder (`src/main/fork_crewHost.ts`). */
export const CREW_HOST_WORDS = ["work", "crew-host"] as const;

export type HostJobOptions = {
  launchctl: Launchctl;
  uid: number;
  /** The app's own label on this Mac; each host's is under it. */
  label: string;
  launcher: Launcher;
  env: Readonly<Record<string, string>>;
};

export const hostLabel = (label: string, id: string): string => `${label}.crew-host.${id}`;

async function hostJobPlist(options: HostJobOptions, id: string, dir: string): Promise<string> {
  return agentPlist({
    label: hostLabel(options.label, id),
    // The build's own folder, not a name that leads to the newest one: the running host's
    // command line is what tells a clean-up that this folder is in use (`folderRuns`).
    launcher: { ...options.launcher, executable: await realpath(options.launcher.executable) },
    command: [...CREW_HOST_WORDS, dir],
    // A crash starts it again, to end the cut turns it held; an end of its own does not.
    keepAlive: { afterFailure: {} },
    interactive: false,
    log: hostPlaces(dir).log,
    env: options.env,
  });
}

export function hostJobs(options: HostJobOptions) {
  const launchd = launchdLifecycle(options.launchctl, options.uid);
  const agentOf = (id: string, dir: string): Agent => ({
    label: hostLabel(options.label, id),
    file: hostPlaces(dir).job,
  });
  return {
    async start(id: string, dir: string): Promise<void> {
      const agent = agentOf(id, dir);
      launchd.write(agent, await hostJobPlist(options, id, dir));
      const loaded = await launchd.load(agent);
      if (loaded !== "running") throw new Error(`launchd did not start a crew host: ${loaded}.`);
    },
    /** Forgets the job of a host whose process is gone, then its folder. */
    async forget(id: string, dir: string): Promise<void> {
      await launchd.stop(hostLabel(options.label, id));
      await rm(dir, { recursive: true, force: true });
    },
  };
}
export type HostJobs = ReturnType<typeof hostJobs>;
