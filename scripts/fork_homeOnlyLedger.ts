import type { Ledger } from "./home-only-ledger.ts";

const windowOnly: Ledger[string] = [{ count: 1, kind: "window" }];
const tool: Ledger[string] = [{ count: 1, kind: "tool" }];

/** The fork's entries of the home-only ledger, in one spread there so a new one adds no line to upstream's file. */
export const FORK_LEDGER: Ledger = {
  // The fork's `infinitary-axi window run` (.capabilities/axi-window-run.md): the command door
  // and a connected program ask these of the first mate's computer, which runs the command on the
  // screen the run names.
  "inf:window:run": tool,
  "inf:window:commands": tool,
  // The first mate moves a screen through its own lines (docs/screens.md): a tool asks these of its home.
  "inf:screens:show": tool,
  "inf:screens:scroll": tool,
  "inf:screens:place": tool,
  // The fork's web view beside a background run (docs/web-view.md, "A window beside a command"):
  // the window shows and sets the web view of its own computer, which the run there serves.
  "inf:run-web-view:state": windowOnly,
  "inf:run-web-view:set": windowOnly,
  "inf:run-web-view:reach": windowOnly,
  "inf:run-web-view:keyless": windowOnly,
};
