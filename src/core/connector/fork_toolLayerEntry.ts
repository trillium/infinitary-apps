/**
 * Fork: what a rebuilt tool layer hands the running app (docs/connector.md,
 * "Reloading the tools"): the tools' class and the rule for which of them a
 * program is served. `scripts/fork_tool-layer.ts` builds this file and what
 * it reaches under `src/core/connector/` into one file the app loads.
 */
export { ConnectorTools, served } from "./connectorTools";
