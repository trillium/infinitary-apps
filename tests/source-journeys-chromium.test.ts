import { expect, it } from "vitest";
import { loadYamlFile, type WorkflowStep as Step, workflowValue } from "./helpers/releaseWorkflows";

// A journeys request naming the web view journey failed on hosted Ubuntu at
// the journey's own chromium.launch() with "Executable doesn't exist" (run
// 48088942022): the Linux journey job fetched Playwright's FFmpeg but never
// its headless Chromium. Every Linux journey job installs it before its
// journeys, whichever suite and lane it runs.
it("installs Playwright's headless Chromium before every Linux journey job's journeys", () => {
  const workflow = loadYamlFile(".github/workflows/source-journeys.yml") as {
    jobs: { "source-desktop": { steps: Step[] } };
  };
  const steps = workflow.jobs["source-desktop"].steps;
  const install = steps.findIndex((step) =>
    step.uses?.endsWith("/.github/actions/browser-chromium"),
  );
  const journeys = steps.findIndex((step) => step.id === "journeys");
  expect(journeys).toBeGreaterThan(-1);
  expect(install).toBeGreaterThan(-1);
  expect(install).toBeLessThan(journeys);
  // In the checkout, where `pnpm exec` finds the project's own Playwright.
  expect(steps[install]?.with?.["working-directory"]).toBe("Application Support/firstmate");
  for (const [suite, lane] of [
    ["affected", "parallel"],
    ["affected", "desktop"],
    ["full", "parallel"],
    ["full", "desktop"],
    ["alone", "alone"],
  ]) {
    const contexts = { inputs: { suite }, matrix: { lane } };
    expect(workflowValue(steps[install]?.if ?? "true", contexts), `${suite} ${lane}`).toBe(true);
  }
});
