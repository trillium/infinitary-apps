import {
  acquireSessionLease,
  runExclusiveStoreTask,
  shareStores,
  tryExclusiveStoreTask,
} from "../../src/core/claude/claudeStoreLease";
import { SharedStores } from "../../src/core/claude/fork_sharedStores";

/**
 * Entry a test bundles and forks: the other process that starts Claude clients
 * on the same accounts (docs/helper/fork_crew-host.md, "The Claude store"). It
 * takes one hold at a time as it is told to, and says once it has it.
 */
export type Told = { take: "session" | "sign-in" | "renewal"; store: string } | { letGo: true };
export type Said = { has: string } | { refused: string } | { letGo: true };

const [root] = process.argv.slice(2);
if (!root) throw new Error("Name the folder both processes mark.");
shareStores(new SharedStores(root));
const say = (said: Said) => process.send?.(said);
let end = () => {};
/** A task's own work: it lasts until it is told to let go. */
const work = (take: string) => () =>
  new Promise<void>((resolve) => {
    end = resolve;
    say({ has: take });
  });

process.on("message", (told: Told) => {
  if ("letGo" in told) {
    end();
    say({ letGo: true });
    return;
  }
  const { take, store } = told;
  if (take === "session")
    void acquireSessionLease(store).then((release) => {
      end = release;
      say({ has: take });
    });
  else if (take === "sign-in") void runExclusiveStoreTask(store, work(take));
  else
    void tryExclusiveStoreTask(store, work(take)).then((ran) => {
      if (!ran.ran) say({ refused: ran.refusal });
    });
});
