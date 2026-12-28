import { callingGitHub } from "../forge";
import type { CrewSupervisorOptions } from "./crewSupervisorOptions";

/**
 * The name the GitHub calls inside each of the supervisor's hooks are counted
 * under (`docs/forge.md`, "Counting GitHub calls").
 */
const CALLERS = {
  readCheckWatch: "check-watch",
  readComments: "pr-comments",
  readMainChecks: "main-check-watch",
  readRunWatch: "run-watch",
  readPull: "pull-state",
  checkCi: "offer-checks",
  checkChange: "crew-check",
  prepareChange: "crew-change",
  openChange: "crew-change",
  mergeCardSteps: "crew-change",
  readWorkflow: "crew-workflow",
  downloadArtifact: "crew-artifact",
  githubRead: "crew-read",
  githubWrite: "crew-write",
  mergePullRequest: "merge",
  mergedStory: "merge",
  removeQueuedApproval: "merge",
  mergeReview: "merge-review",
  reviewGate: "review-gate",
  closePullRequest: "pull-close",
  sendWriteAsk: "approved-write",
  sendTakenIntegrationAsk: "approved-write",
} as const satisfies Partial<Record<keyof CrewSupervisorOptions, string>>;

/** Names each hook in place, so the options' getters stay getters. */
export function namedGitHubCallers(options: CrewSupervisorOptions): void {
  const hooks = options as unknown as Record<string, ((...args: unknown[]) => unknown) | undefined>;
  for (const [key, name] of Object.entries(CALLERS)) {
    const hook = hooks[key];
    if (hook) hooks[key] = (...args) => callingGitHub(name, () => hook.apply(hooks, args));
  }
}
