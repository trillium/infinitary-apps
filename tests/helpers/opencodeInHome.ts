/**
 * The stand-in as the `opencode` installed in a launch's scratch HOME, the
 * first folder the app looks in, for journeys.
 *
 * @journey-area src/core/opencode/
 */

import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const STAND_IN = join(import.meta.dirname, "opencodeStandIn.ts");

export function openCodeStandInInHome(home: string): void {
  const bin = join(home, ".opencode", "bin");
  mkdirSync(bin, { recursive: true });
  const scenario = join(bin, "scenario.json");
  const log = join(bin, "opencode-log.jsonl");
  writeFileSync(scenario, JSON.stringify({ turns: [] }));
  writeFileSync(log, "");
  const program = join(bin, "opencode");
  writeFileSync(
    program,
    `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(STAND_IN)} ${JSON.stringify(scenario)} ${JSON.stringify(log)}\n`,
  );
  chmodSync(program, 0o755);
}
