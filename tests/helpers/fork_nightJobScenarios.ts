import type { Scenario } from "./ciJobNames";

/** What starts the fork's two night workflows, for the job names test: each by its schedule and by hand. */
export const FORK_NIGHT_SCENARIOS: { file: string; trigger: string; scenario: Scenario }[] = [
  "fork-main-night.yml",
  "fork_main-night-result.yml",
].flatMap((file) =>
  [
    ["Daily", "schedule"],
    ["Manual request", "workflow_dispatch"],
  ].map(([trigger = "", event_name]) => ({
    file,
    trigger,
    scenario: { github: { event_name, repository_owner: "trillium" } },
  })),
);
