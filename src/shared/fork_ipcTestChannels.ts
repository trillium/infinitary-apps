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
