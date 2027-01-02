import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication } from "@playwright/test";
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
      // Before the scratch folders go, which hold what each stand-in knows of its hosts.
      process.prependListener("exit", () => {
        for (const { manager } of everyLaunch.values())
          try {
            endHosts(manager);
          } catch (error) {
            console.error("[crew-hosts] a crew host outlived its journeys:", error);
          }
      });
    run = crewHostRun();
    // A journey reads a task's page in the process that draws it (`inCrewHosts`).
    run.manager.everySwitch(["--inspect=0"]);
    everyLaunch.set(userDataDir, run);
  }
  return run.env;
}

/** The jobs of every host the stand-in was asked to start that runs now. */
function hostsOf(manager: ServiceManagerStandIn): string[] {
  const state = join(manager.dir, "state");
  const logs = existsSync(state) ? readdirSync(state).filter((name) => name.endsWith(".log")) : [];
  return logs.map((name) => name.slice(0, -".log".length)).filter(manager.running);
}

/** As launchd's own stop: asked first, so each host ends the clients it started, and by force after that. */
function endHosts(manager: ServiceManagerStandIn): void {
  const hosts = hostsOf(manager);
  for (const host of hosts) {
    const pid = manager.runs(host).at(-1);
    if (pid) process.kill(pid, "SIGTERM");
  }
  const wait = new Int32Array(new SharedArrayBuffer(4));
  for (let looks = 0; looks < 200 && hosts.some(manager.running); looks += 1)
    Atomics.wait(wait, 0, 0, 50);
  manager.stopAll();
}

/**
 * Ends the hosts a quit of the app left running, as a restart of the computer
 * does: a journey about what a crewmate lost in a quit says so between its two
 * launches, since a host loses nothing. Nothing to end with no host.
 */
export function endCrewHosts(): void {
  for (const { manager } of everyLaunch.values()) endHosts(manager);
}

/**
 * A read of a task's page (`onPage`), asked of the app first and then of each
 * crew host: with the crew in hosts, the page is drawn in the one that holds
 * its task.
 */
export const inHostsToo =
  <A extends unknown[]>(read: (app: ElectronApplication, ...asked: A) => Promise<unknown>) =>
  async (app: ElectronApplication, ...asked: A): Promise<unknown> => {
    const here = await read(app, ...asked);
    if (here !== null && here !== undefined) return here;
    // The same read, whose `evaluate` runs in the hosts instead.
    const hosts = { evaluate: inCrewHosts } as unknown as ElectronApplication;
    return read(hosts, ...asked);
  };

type InMain<A> = (electron: typeof import("electron"), arg: A) => Promise<unknown>;

/**
 * What `read` answers in the main process of the first crew host where it
 * answers anything, or null: where a held crewmate's page is, which
 * `app.evaluate` cannot reach. `read` runs there by its source, as one given
 * to `app.evaluate` does.
 */
export async function inCrewHosts<A>(read: InMain<A>, arg: A): Promise<unknown> {
  const expression = `(${read})(process.getBuiltinModule("module").createRequire("/")("electron"), ${JSON.stringify(arg)})`;
  for (const { manager } of everyLaunch.values()) {
    for (const job of hostsOf(manager)) {
      const address = [...manager.said(job).matchAll(/Debugger listening on (ws:\S+)/g)].at(
        -1,
      )?.[1];
      const answer = address ? await evaluateAt(address, expression) : null;
      if (answer !== null && answer !== undefined) return answer;
    }
  }
  return null;
}

function evaluateAt(address: string, expression: string): Promise<unknown> {
  return new Promise((resolve) => {
    const socket = new WebSocket(address);
    // A host that ended as it was asked draws no page.
    socket.onerror = () => resolve(null);
    socket.onclose = () => resolve(null);
    socket.onopen = () =>
      socket.send(
        JSON.stringify({
          id: 1,
          method: "Runtime.evaluate",
          params: { expression, awaitPromise: true, returnByValue: true },
        }),
      );
    socket.onmessage = ({ data }) => {
      const said = JSON.parse(String(data));
      if (said.id !== 1) return;
      resolve(said.result?.result?.value ?? null);
      socket.close();
    };
  });
}
