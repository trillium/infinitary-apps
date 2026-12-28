import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { staleGeneratedFile } from "./github-errors.ts";
import { openModuleRunner, REPO_ROOT } from "./moduleRunner.ts";

/**
 * The iPhone's line ender match is checked against the desktop's: this writes the desktop's phrase table
 * (`src/shared/fork_lineEnderCases.ts`) beside the words it is matched with, for `PhoneLineEndersTests`
 * (docs/composer.md, "Line enders"). Only the iPhone reads it; the Android app has no line enders.
 */
const OUT = join(REPO_ROOT, "ios/Infinitary/InfinitaryKit/Tests/InfinitaryKitTests/Fixtures/fork_PhoneLineEnders.generated.json");

const runner = await openModuleRunner();
try {
  const { LINE_ENDER_CASES } = await runner.import<typeof import("../src/shared/fork_lineEnderCases.ts")>(join(REPO_ROOT, "src/shared/fork_lineEnderCases.ts"));
  const { DEFAULT_LINE_ENDERS } = await runner.import<typeof import("../src/shared/lineEnders.ts")>(join(REPO_ROOT, "src/shared/lineEnders.ts"));
  const text = `${JSON.stringify({ words: DEFAULT_LINE_ENDERS.words, cases: LINE_ENDER_CASES }, null, 2)}\n`;
  if (process.argv.includes("--check")) {
    let current = "";
    try { current = readFileSync(OUT, "utf8"); } catch {}
    if (current !== text) throw staleGeneratedFile(OUT, "node scripts/fork_generate-phone-line-enders.ts");
  } else writeFileSync(OUT, text);
} finally {
  await runner.close();
}
