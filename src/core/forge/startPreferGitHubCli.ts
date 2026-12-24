import type { GitHubCliProofRequest } from "@shared/githubCliPreference";
import type { ComputerSignIns } from "@shared/signIns";
import { contractChange, listsChange } from "../connection/contractChanges";
import type { WorkDevices } from "../placed/workDevices";
import { githubCliFor } from "./githubCli";
import { type ForgeRepo, forgeLocationOf, githubApiBaseUrl } from "./index";
import { PreferGitHubCli, type TriedFirst } from "./preferGitHubCli";
import type { ForgeSignIns } from "./signIns";

/** A computer that proves GitHub CLI and replaces its sign-in on the home's order (`github-cli-preferred.md`). */
const GITHUB_CLI_PREFERRED = contractChange("github-cli-preferred");

const GITHUB_COM = "github.com";

/** The most repositories sent to a computer to check; it needs one it can read and push to. */
const REPOS_SENT = 8;

/**
 * The home's wiring of "Use GitHub CLI for GitHub" (`preferGitHubCli.ts`):
 * the home's own sign-in and each computer that runs work, over the same
 * `ForgeSignIns` and `DeviceSignIns` the Settings rows use.
 */
export function startPreferGitHubCli(options: {
  packaged: boolean;
  enabled: () => boolean;
  forges: ForgeSignIns;
  computers: {
    deviceIds: () => string[];
    lastSaid: (deviceId: string) => ComputerSignIns | null;
  };
  work: Pick<WorkDevices, "ask" | "inReach" | "version">;
  repos: () => readonly (ForgeRepo & { runsOn?: string | null })[];
  changed: () => void;
}): PreferGitHubCli {
  const rowOf = (signIns: ComputerSignIns | null) =>
    signIns?.forges?.signIns.find((row) => row.host === GITHUB_COM) ?? null;
  const reposFor = (computer: string | null): string[] => {
    const named = options
      .repos()
      .flatMap((entry) => {
        const location = forgeLocationOf(entry);
        return location.host === GITHUB_COM && location.owner && location.name
          ? [{ on: entry.runsOn ?? null, name: `${location.owner}/${location.name}` }]
          : [];
      })
      .sort((a, b) => Number(b.on === computer) - Number(a.on === computer));
    return [...new Set(named.map((entry) => entry.name))].slice(0, REPOS_SENT);
  };
  return new PreferGitHubCli({
    enabled: options.enabled,
    home: {
      forges: options.forges,
      cli: githubCliFor({ packaged: options.packaged }),
      apiBaseUrl: githubApiBaseUrl({ packaged: options.packaged }),
      log: (line) => console.info(`[github-cli] ${line}`),
    },
    homeRow: () => {
      const row = options.forges.view().signIns.find((entry) => entry.host === GITHUB_COM);
      return row ? { login: row.login, ...(row.way ? { way: row.way } : {}) } : null;
    },
    computers: {
      ids: options.computers.deviceIds,
      said: (deviceId) => {
        const signIns = options.computers.lastSaid(deviceId);
        if (!signIns?.forges) return null;
        const row = rowOf(signIns);
        return {
          row: row ? { login: row.login, ...(row.way ? { way: row.way } : {}) } : null,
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
    changed: options.changed,
    log: (line) => console.info(line),
  });
}

/** Waits out the start, so a computer's first report and the home's first health read come first. */
const START_AFTER_MS = 15_000;

/**
 * Wires the home's `PreferGitHubCli` to what it listens to and what it
 * guards: each computer's report of its sign-ins, and the "Sign in to
 * GitHub" card, which tries GitHub CLI before it is raised.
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
  hostCards: { cliFirst?: (host: string, deviceId?: string) => Promise<TriedFirst> | undefined };
}): PreferGitHubCli {
  const prefer = startPreferGitHubCli({
    packaged: options.packaged,
    enabled: () => options.settings.getUseGitHubCli(),
    forges: options.forges,
    computers: options.signIns,
    work: options.work,
    repos: () => options.repos.list(),
    changed: () => {},
  });
  options.devices.hearSignIns((deviceId) => prefer.reported(deviceId));
  options.hostCards.cliFirst = (host, deviceId) => prefer.beforeCard(host, deviceId);
  const timer = setTimeout(() => prefer.runAll(), START_AFTER_MS);
  timer.unref();
  return prefer;
}
