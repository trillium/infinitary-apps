import type { GitHubCliProofRequest } from "@shared/fork_githubCliPreference";
import type { ComputerSignIns } from "@shared/signIns";
import { contractChange, listsChange } from "../connection/contractChanges";
import type { WorkDevices } from "../placed/workDevices";
import { PreferGitHubCli, type TriedFirst } from "./fork_preferGitHubCli";
import { githubCliFor } from "./githubCli";
import { type ForgeRepo, forgeLocationOf, githubApiBaseUrl } from "./index";
import type { ForgeSignIns } from "./signIns";

/** A computer that proves GitHub CLI and replaces its sign-in on the home's order (`github-cli-preferred.md`). */
const GITHUB_CLI_PREFERRED = contractChange("github-cli-preferred");

const GITHUB_COM = "github.com";

/** The most repositories sent to a computer to check; it needs one it can read and push to. */
const REPOS_SENT = 8;

/** Waits out the start, so a computer's first report and the home's first health read come first. */
const START_AFTER_MS = 15_000;

/**
 * The home's wiring of "Use GitHub CLI for GitHub" (`fork_preferGitHubCli.ts`):
 * the home's own sign-in and each computer that runs work, over the same
 * `ForgeSignIns` and `DeviceSignIns` the Settings rows use. It listens to each
 * computer's report of its sign-ins and guards the "Sign in to GitHub" card,
 * which tries GitHub CLI before it is raised.
 */
export function startHomePreferGitHubCli(options: {
  packaged: boolean;
  settings: { getUseGitHubCli: () => boolean };
  forges: ForgeSignIns;
  signIns: {
    deviceIds: () => string[];
    lastSaid: (deviceId: string) => ComputerSignIns | null;
  };
  work: Pick<WorkDevices, "ask" | "inReach" | "version">;
  devices: { hearSignIns: (heard: (deviceId: string) => void) => void };
  repos: { list: () => readonly (ForgeRepo & { runsOn?: string | null })[] };
  /** Whether a computer's setup card is on the stack, which asks for its first GitHub sign-in. */
  setupCardUp: (deviceId: string) => boolean;
  hostCards: { cliFirst?: (host: string, deviceId?: string) => Promise<TriedFirst> | undefined };
}): PreferGitHubCli {
  const computers = options.signIns;
  const rowOf = (signIns: ComputerSignIns | null) =>
    signIns?.forges?.signIns.find((row) => (row.key ?? row.host) === GITHUB_COM) ?? null;
  const reposFor = (computer: string | null): string[] => {
    const named = options.repos
      .list()
      .flatMap((entry) => {
        const location = forgeLocationOf(entry);
        return location.host === GITHUB_COM && location.owner && location.name
          ? [{ on: entry.runsOn ?? null, name: `${location.owner}/${location.name}` }]
          : [];
      })
      .sort((a, b) => Number(b.on === computer) - Number(a.on === computer));
    return [...new Set(named.map((entry) => entry.name))].slice(0, REPOS_SENT);
  };
  const prefer = new PreferGitHubCli({
    enabled: () => options.settings.getUseGitHubCli(),
    home: {
      forges: options.forges,
      cli: githubCliFor({ packaged: options.packaged }),
      apiBaseUrl: githubApiBaseUrl({ packaged: options.packaged }),
      log: (line) => console.info(`[github-cli] ${line}`),
    },
    homeRow: () => {
      const row = options.forges
        .view()
        .signIns.find((entry) => (entry.key ?? entry.host) === GITHUB_COM);
      return row
        ? { login: row.login, state: row.state, ...(row.way ? { way: row.way } : {}) }
        : null;
    },
    computers: {
      ids: () => computers.deviceIds(),
      said: (deviceId) => {
        const signIns = computers.lastSaid(deviceId);
        if (!signIns?.forges) return null;
        const row = rowOf(signIns);
        return {
          row: row
            ? { login: row.login, state: row.state, ...(row.way ? { way: row.way } : {}) }
            : null,
          githubCli: signIns.forges.githubCli === true,
        };
      },
      takes: (deviceId) =>
        listsChange(options.work.version(deviceId)?.changes, GITHUB_CLI_PREFERRED),
      inReach: (deviceId) => options.work.inReach(deviceId),
      ask: (deviceId: string, request: GitHubCliProofRequest) =>
        options.work.ask(deviceId, "inf:sign-ins:forge-prefer-cli", [request]),
    },
    repos: reposFor,
    health: (host, line) => options.forges.noteHealth(host, line),
    log: (line) => console.info(line),
  });
  options.devices.hearSignIns((deviceId) =>
    prefer.reported(deviceId, options.setupCardUp(deviceId)),
  );
  options.hostCards.cliFirst = (host, deviceId) => prefer.beforeCard(host, deviceId);
  const timer = setTimeout(() => prefer.runAll(), START_AFTER_MS);
  timer.unref();
  return prefer;
}
