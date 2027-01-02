/**
 * The fork's own test files that need a Mac, which `MAC_UNIT_FILES` in
 * scripts/mac-unit-tests.ts holds through one line: upstream's list stays
 * upstream's, so a file the fork adds is listed here and never there
 * (scripts/fork_pathway_check.ts).
 */
export const FORK_MAC_UNIT_FILES = [
  // The side-by-side switch's hold and kept fixes, on the same stand-ins as tests/app-switch.test.ts.
  "tests/fork_app-switch-hold.test.ts",
  // The same switch among real load runs: the Mac's ps, plutil and the compiled run supervisor.
  "tests/fork_app-switch-load-runs.test.ts",
  // The name a home in a versioned folder sends its app under: the Mac's own tar and codesign.
  "src/core/devices/fork_sentAppName.integration.test.ts",
] as const;
