/**
 * The fork's own unit test files that run in `unit-isolated`, which
 * `isolatedUnit` in vitest.config.ts holds through one line: upstream's list
 * stays upstream's, so a file the fork adds is listed here and never there
 * (scripts/fork_pathway_check.ts).
 */
export const FORK_ISOLATED_UNIT_FILES = [
  // Each reads the options the Claude SDK is handed, and the SDK sets an environment name on import.
  "src/core/claude/fork_{onlyModel,keptConversation}.test.ts",
  // customApiAccountsFixture.ts stubs the environment and closes its stores in hooks that register once per worker.
  "src/core/connector/fork_accountTools.test.ts",
  // Mocks the shipped Claude list (`claudeModels.ts`) with an earlier build's.
  "src/core/models/fork_tokenFileLists.test.ts",
  // Mocks electron for the window's own buttons.
  "src/main/fork_windowControls.test.ts",
  "src/renderer/src/app/fork_screenSteps.test.ts",
];
