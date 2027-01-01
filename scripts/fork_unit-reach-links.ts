import type { ContractDependency } from "./module-imports.ts";

/**
 * The fork's own rows beside upstream's CONTRACT_DEPENDENCIES (scripts/unit-reach-links.ts), in a file of their own
 * so an upstream merge never conflicts on them (docs/testing/fork_pathway-check.md).
 */
export const FORK_LINKS: readonly ContractDependency[] = [
  // The batch confirm's test reads every journey at run time, and the read ledger holds no reads for it: a journey
  // missing from the confirm's Chromium list first failed in the fork's nightly main check (FORK-2288).
  {
    owns: (path) => /^tests\/e2e\/[^/]+\.spec\.ts$/.test(path),
    readers: ["tests/batch-confirm-action.test.ts"],
  },
];
