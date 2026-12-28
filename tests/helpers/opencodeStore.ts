/**
 * A computer's account store with OpenCode's free models turned on, as the
 * app builds it (`createAccountStore`), its program the stand-in that speaks
 * OpenCode's protocol and offers `offered`.
 */

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createAccountStore } from "../../src/core/models/accountStore";
import { OpenCodeAuthBackend } from "../../src/core/opencode/opencodeAuth";
import { OPENCODE_FREE_PROVIDER_ID } from "../../src/shared/opencode";
import { scratchDir } from "./scratchDirs";

const STAND_IN = join(import.meta.dirname, "opencodeStandIn.ts");

export async function openCodeStore(offered: { value: string; name: string }[]) {
  const home = scratchDir("infinitary-opencode-store-");
  const scenario = join(home, "scenario.json");
  writeFileSync(scenario, JSON.stringify({ offered }));
  const store = createAccountStore(
    { accountsDir: join(home, "accounts") },
    {
      backends: [
        new OpenCodeAuthBackend({
          env: () => ({ HOME: home, PATH: process.env.PATH }),
          program: () => ({
            command: process.execPath,
            args: [STAND_IN, scenario, join(home, "log.jsonl")],
          }),
        }),
      ],
      packaged: false,
      claudeConfigDir: () => join(home, "claude-config"),
      rail: { protectedIds: () => [] },
    },
  );
  const { id } = await store.vault.add(OPENCODE_FREE_PROVIDER_ID, "oauth", {} as never);
  await store.vault.status(id, { refresh: true });
  return { vault: store.vault, id };
}
