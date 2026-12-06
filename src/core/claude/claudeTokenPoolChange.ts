import type {
  ClaudeTokenPoolChange,
  ClaudeTokenPoolChanged,
  ClaudeTokenPoolProblem,
  ClaudeTokenPoolView,
} from "@shared/claudeTokenPool";
import type { IntegrationKeys } from "../integrations/secrets";
import { type ClaudeTokenPoolStore, keepClaudeTokenPool } from "./claudeTokenPoolStore";

/**
 * What the pool box in Settings asks of the saved pool, one request for each
 * of its controls (`claudeTokenPool.ts` in `src/shared`). The store is the
 * file's one writer; this only routes a request to it and answers with the
 * view it leaves, so the window never holds a stale one.
 */
export function claudeTokenPoolRoutes(store: ClaudeTokenPoolStore): {
  view: () => Promise<ClaudeTokenPoolView>;
  change: (change: ClaudeTokenPoolChange) => Promise<ClaudeTokenPoolChanged>;
} {
  const view = (): Promise<ClaudeTokenPoolView> => store.describe();
  const answer = async (
    done: { saved: true } | { saved: false; problem: ClaudeTokenPoolProblem },
  ): Promise<ClaudeTokenPoolChanged> => (done.saved ? { saved: true, view: await view() } : done);
  return {
    view,
    async change(change) {
      switch (change.op) {
        case "save":
          return answer(
            store.save({
              rule: change.rule,
              reservePercent: change.reservePercent,
              source: change.source,
              ...(change.allowance ? { allowance: change.allowance } : {}),
              allowPlainHttp: change.allowPlainHttp,
            }),
          );
        case "add":
          return answer(
            await store.add({
              account: change.account,
              ...(change.value !== undefined ? { value: change.value } : {}),
              ...(change.file !== undefined ? { file: change.file } : {}),
            }),
          );
        case "replace":
          return answer(await store.replace({ account: change.account, value: change.value }));
        case "rename":
          return answer(store.rename(change.account, change.name));
        case "move":
          store.move(change.account, change.to);
          return answer({ saved: true });
        case "pause":
          store.pause(change.account, change.paused);
          return answer({ saved: true });
        case "remove":
          await store.remove(change.account);
          return answer({ saved: true });
      }
    },
  };
}

/** The saved pool, opened and applied, with its routes. */
export const keepClaudeTokenPoolRoutes = (userData: string, keys: IntegrationKeys) =>
  claudeTokenPoolRoutes(keepClaudeTokenPool(userData, keys));
