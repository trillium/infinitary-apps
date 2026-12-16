/**
 * An `opencode` on the search path that is the stand-in, for journeys.
 *
 * @journey-area src/core/opencode/
 */

import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scratchDir } from "./scratchDirs";

const STAND_IN = join(import.meta.dirname, "opencodeStandIn.ts");

export function openCodeStandInOnPath(): { PATH: string } {
  const home = scratchDir("infinitary-opencode-chip-");
  const bin = join(home, "bin");
  mkdirSync(bin);
  const scenario = join(home, "scenario.json");
  const log = join(home, "opencode-log.jsonl");
  writeFileSync(scenario, JSON.stringify({ turns: [] }));
  writeFileSync(log, "");
  const program = join(bin, "opencode");
  writeFileSync(
    program,
    `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(STAND_IN)} ${JSON.stringify(scenario)} ${JSON.stringify(log)}\n`,
  );
  chmodSync(program, 0o755);
  return { PATH: `${bin}:${process.env.PATH ?? ""}` };
}
