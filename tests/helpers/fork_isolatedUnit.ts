/**
 * The fork's unit tests that keep a worker to themselves (vitest.config.ts,
 * `isolatedUnit`), each with what makes it need one, in one spread there so a
 * new one adds no line to upstream's list.
 */
export const forkIsolatedUnit = [
  // Boots a core to drive the first mate's screen moves; mocks utilityQos like the other booted-core tests.
  "src/core/fork_screenMoves.core.test.ts",
  // Each reads the options the Claude SDK is handed, and the SDK sets an environment name on import.
  "src/core/claude/fork_{onlyModel,keptConversation}.test.ts",
  // Mocks electron for the window's own buttons.
  "src/main/fork_windowControls.test.ts",
  // Mocks the shipped Claude list (`claudeModels.ts`) with an earlier build's.
  "src/core/models/fork_tokenFileLists.test.ts",
  // Mocks modules its step tests reload, which a shared worker may already hold.
  "src/renderer/src/app/fork_screenSteps.test.ts",
];
