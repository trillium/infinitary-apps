/** The workflow file whose pull_request run the wait waits for. */
export const CI_WORKFLOW: string;
/** How long the wait reads before it fails, in milliseconds. */
export const LIMIT_MS: number;
/** How long the wait sleeps between reads, in milliseconds. */
export const INTERVAL_MS: number;
/** A workflow run as GitHub's run list returns it, as far as the wait reads it. */
export type ListedRun = {
  id?: number;
  status?: string;
  event?: string;
  head_sha?: string;
  head_branch?: string | null;
  head_repository?: { full_name?: string } | null;
};
/** The pull request of the event, as far as the wait reads it. */
export type EventPull = {
  number?: number;
  head: { sha: string; ref: string; repo?: { full_name?: string } | null };
  base?: { ref?: string };
};
/** A pull request as GitHub's pull request read returns it, as far as the wait reads it. */
export type PullReading = EventPull & {
  mergeable?: boolean | null;
  mergeable_state?: string;
};
/** The ci run GitHub lists for the pull request's version, if any. */
export function ciRunFor<T extends ListedRun>(runs: T[], pull: EventPull): T | undefined;
/** Waits until GitHub lists the version's ci run; fails the job at once on a conflict, otherwise at the limit. */
export function waitForCiRun(options: {
  github: {
    rest: {
      actions: {
        listWorkflowRuns: (params: Record<string, unknown>) => Promise<{
          data: { workflow_runs?: ListedRun[] };
        }>;
      };
      pulls: {
        get: (params: Record<string, unknown>) => Promise<{ data: PullReading }>;
      };
    };
  };
  context: { repo: { owner: string; repo: string }; payload: { pull_request?: EventPull } };
  core: {
    info: (line: string) => void;
    warning: (line: string) => void;
    setFailed: (line: string) => void;
  };
  workflow?: string;
  limitMs?: number;
  intervalMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<"listed" | "conflicts" | "not listed" | "no pull request">;
