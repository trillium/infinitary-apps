import { expect, it, vi } from "vitest";
import { decodeContext, setup } from "../../../tests/helpers/firstmateHarness";
import { seatTool } from "../axi/appToolWords";

// Intent: FORK-31's approved part ask-each-change (contract revision ask-each-change-target): the first
// mate picks where one change goes. The rule is served only on the row of a project that asks, since
// create_task's own parameters point here (docs/orchestrator-contract.md, "How a trim works").
it("says how to pick a change's target only on the row of a project that asks on each change", async () => {
  const { agent, session, repos } = setup();
  const { repo } = await repos.setup({ kind: "adopt", path: process.cwd() });
  const next = async () => {
    await agent.converse("Fix the typo in the readme.");
    const context = decodeContext(session.prompts.at(-1) as string) as {
      project_scopes?: { projects: { target_project?: string }[] };
    };
    session.resolveNextPrompt();
    await vi.waitFor(() => expect(agent.isBusy()).toBe(false));
    return context.project_scopes?.projects[0];
  };
  const settled = await next();
  expect(settled).toBeDefined();
  expect(settled?.target_project).toBeUndefined();
  const at = (id: number, fullName: string) => ({
    id,
    fullName,
    origin: `https://github.com/${fullName}.git`,
  });
  repos.setContribution(repo.id, {
    upstream: at(1, "examples/project"),
    fork: at(2, "contributor/project"),
    destination: "ask",
  });
  const asking = (await next())?.target_project;
  expect(asking).toContain(`on ${seatTool("create_task")} pass target, original or fork`);
  expect(asking).toContain("target_reason, one line the captain's card quotes");
  expect(asking).toContain("to the fork without one");
});
