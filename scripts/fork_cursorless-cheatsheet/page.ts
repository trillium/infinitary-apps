/**
 * Writes Cursorless's own cheatsheet page for what Infinitary's window answers
 * (docs/hats.md, "The cheatsheet"): Cursorless's template beside this file
 * with the window's sections from `buildCheatsheetData`, in the words of the
 * person's Talon file when one is given.
 *
 *   node scripts/fork_cursorless-cheatsheet/page.ts --out <folder> [--words <state.json>]
 *
 * It writes <folder>/index.html whole, through a temporary file, so the page
 * server never serves half a page. A words file that is missing or is not
 * Talon's spoken forms leaves Cursorless's own words, and a line on standard
 * error says so. It prints each section's name and row count.
 */
import { readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { writeCompiledMessages } from "../generate-messages.ts";
import { openModuleRunner, REPO_ROOT } from "../moduleRunner.ts";

type Data = { sections: unknown[] };
type Answer = { status: "read"; entries: unknown[] } | { status: "missing" | "unreadable" };

const { values } = parseArgs({
  options: { out: { type: "string" }, words: { type: "string" } },
  strict: true,
});
if (!values.out) {
  console.error("usage: node scripts/fork_cursorless-cheatsheet/page.ts --out <folder> [--words <state.json>]");
  process.exit(2);
}
const out = resolve(values.out);

// The window's words compile from the catalog; a checkout that never built has no compiled module yet.
writeCompiledMessages(REPO_ROOT);
const runner = await openModuleRunner();
try {
  const words = await runner.import<{
    spokenFormsFromText: (text: string) => Answer;
    SPOKEN_FORMS_MAX_BYTES: number;
  }>("/src/shared/cursorlessWords.ts");
  const { buildCheatsheetData } = await runner.import<{
    buildCheatsheetData: (own?: unknown[]) => Data;
  }>("/src/renderer/src/hats/cheatsheetBuild.ts");
  const { cheatsheetPageHtml, cheatsheetPageInfo } = await runner.import<{
    cheatsheetPageHtml: (template: string, data: Data) => string;
    cheatsheetPageInfo: (data: Data) => { sections: { name: string; items: unknown[] }[] };
  }>("/src/renderer/src/hats/fork_cheatsheetPage.ts");

  const answer = ((): Answer => {
    if (!values.words) return { status: "missing" };
    try {
      if (statSync(values.words).size > words.SPOKEN_FORMS_MAX_BYTES) return { status: "unreadable" };
      return words.spokenFormsFromText(readFileSync(values.words, "utf8"));
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "ENOENT"
        ? { status: "missing" }
        : { status: "unreadable" };
    }
  })();
  if (values.words && answer.status !== "read")
    console.error(`${values.words} is ${answer.status}: the page shows Cursorless's own words`);
  const data = buildCheatsheetData(answer.status === "read" ? answer.entries : undefined);
  const template = readFileSync(join(REPO_ROOT, "scripts/fork_cursorless-cheatsheet/template.html"), "utf8");
  writeFileSync(join(out, "index.html.new"), cheatsheetPageHtml(template, data));
  renameSync(join(out, "index.html.new"), join(out, "index.html"));
  const counts = cheatsheetPageInfo(data).sections.map((s) => `${s.name}: ${s.items.length}`);
  console.log(`${answer.status === "read" ? "your Talon words" : "Cursorless's words"}; ${counts.join(", ")}`);
} finally {
  await runner.close();
}
