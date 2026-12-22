import { appendFile, mkdir, readFile } from "node:fs/promises";
import { join, posix } from "node:path";
import { DESIGN_SKILL_ID, WORKSPACE_SKILLS_DIR } from "./workspaceSkills";

/**
 * The app's own design skill stays out of the history of a personal
 * workspace the app creates (docs/personal-panels.md, "The skills").
 *
 * The copy is some two hundred files and 6.5 MB that every seed makes match
 * the running app's, so its history says nothing the app's version does
 * not. Staging it was most of a fresh home's personal-workspace step: git
 * writes one loose object per file, which a busy disk stretches to seconds.
 * The workspace's own `.git/info/exclude` names it, so neither the seed nor
 * a turn's `git add -A` stages it and `git status` stays clean; the line
 * sits in the git folder rather than a `.gitignore`, which is the captain's.
 *
 * A workspace an earlier build created tracks the copy and has no such
 * line, and keeps tracking it: an exclude never applies to a tracked file,
 * so a heal that left the copy out there would leave its changes for the
 * next turn's commit to take.
 */
export const DESIGN_SKILL_PATH = join(WORKSPACE_SKILLS_DIR, DESIGN_SKILL_ID);

/** Git's patterns separate with `/` on every system. */
const EXCLUDE_LINE = `/${posix.join(".claude", "skills", DESIGN_SKILL_ID)}/`;

function excludeFile(dir: string): string {
  return join(dir, ".git", "info", "exclude");
}

async function excludeText(dir: string): Promise<string> {
  return readFile(excludeFile(dir), "utf8").catch(() => "");
}

const holdsLine = (text: string): boolean => text.split(/\r?\n/).includes(EXCLUDE_LINE);

/** For a repository the seed has just initialised, whose git folder is `.git` inside it. */
export async function keepDesignSkillOutOfHistory(dir: string): Promise<void> {
  const text = await excludeText(dir);
  if (holdsLine(text)) return;
  await mkdir(join(dir, ".git", "info"), { recursive: true });
  await appendFile(
    excludeFile(dir),
    `${text === "" || text.endsWith("\n") ? "" : "\n"}${EXCLUDE_LINE}\n`,
  );
}

/**
 * What a heal commits: the paths it wrote, less the design skill where the
 * workspace keeps it out. `git add` refuses a path its exclude ignores, and
 * that refusal would fail the whole heal's commit.
 */
export async function pathsToCommit(dir: string, written: string[]): Promise<string[]> {
  if (!written.includes(DESIGN_SKILL_PATH)) return written;
  if (!holdsLine(await excludeText(dir))) return written;
  return written.filter((path) => path !== DESIGN_SKILL_PATH);
}
