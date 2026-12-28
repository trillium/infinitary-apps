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
  head: { sha: string; ref: string; repo?: { full_name?: string } | null };
};
/** The ci run GitHub lists for the pull request's version, if any. */
export function ciRunFor<T extends ListedRun>(runs: T[], pull: EventPull): T | undefined;
/** Waits until GitHub lists the version's ci run, or fails the job at the limit. */
export function waitForCiRun(options: {
  github: {
    rest: {
      actions: {
        listWorkflowRuns: (params: Record<string, unknown>) => Promise<{
          data: { workflow_runs?: ListedRun[] };
        }>;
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
}): Promise<"listed" | "not listed" | "no pull request">;
