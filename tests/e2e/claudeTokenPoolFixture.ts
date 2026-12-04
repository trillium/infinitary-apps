/**
 * INF-2394: fixture ownership follows the product reader.
 * @journey-area src/core/claude/claudeTokenPoolStore.ts
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scratchDir } from "../helpers/scratchDirs";

/** Saves a one-token pool in the app's data folder, the token in its own 0600 file. */
export function savePoolOfOne(userDataDir: string, account: string, token: string): void {
  const tokens = scratchDir("infinitary-pool-tokens-");
  mkdirSync(tokens, { recursive: true });
  const file = join(tokens, "work.token");
  writeFileSync(file, `${token}\n`, { mode: 0o600 });
  writeFileSync(
    join(userDataDir, "claude-token-pool.json"),
    JSON.stringify({
      v: 1,
      rule: "order",
      reservePercent: 10,
      source: "none",
      allowPlainHttp: false,
      tokens: [{ account, file }],
      holds: {},
    }),
    { mode: 0o600 },
  );
}
