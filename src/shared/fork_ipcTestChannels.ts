/**
 * Fork: the connector's requests a paired view may ask, as the contract
 * test's list of them reads (`ipc.test.ts`, "lets a paired view ask every
 * request but what stays on the first mate's own computer"). They are typed
 * here, in the order that list sorts them, and spread there in one line, so a
 * new one adds no line to upstream's test.
 */
export const CONNECTOR_VIEW_CHANNELS = [
  "inf:connector:account-setup",
  "inf:connector:account-setup:get",
  "inf:connector:account-setup:set",
  "inf:connector:allowed",
  "inf:connector:answer-link",
  "inf:connector:batch:get",
  "inf:connector:batch:set",
  "inf:connector:moves:get",
  "inf:connector:moves:set",
  "inf:connector:pause",
  "inf:connector:remove",
  "inf:connector:usage:get",
  "inf:connector:usage:set",
  "inf:connector:zoom:get",
  "inf:connector:zoom:set",
] as const;

/**
 * The account requests a paired view may ask that the fork adds, typed and
 * spread the same way: the account model rules (docs/fork_account-models.md)
 * and the Use when rules with their Use anyway (docs/use-when.md).
 */
export const MODEL_RULE_VIEWS = [
  "inf:accounts:model-rules:account",
  "inf:accounts:model-rules:on",
  "inf:accounts:model-rules:only",
  "inf:accounts:model-rules:read",
] as const;
export const USE_ANYWAY_VIEWS = [
  "inf:accounts:use-anyway",
  "inf:accounts:use-anyway-offer:get",
  "inf:accounts:use-anyway-offer:set",
] as const;
export const USE_WHEN_VIEWS = ["inf:accounts:use-when", "inf:accounts:use-when:read"] as const;
