import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { APP_GIT_NAME, git } from "../workspace/git";
import { commitWorkspace } from "./liveWorkspace";
import { seedPersonalWorkspace } from "./workspace";
import { DESIGN_SKILL_ID, WORKSPACE_SKILLS_DIR } from "./workspaceSkills";

// This file chains real git and is not about the utility-QoS clamp, so what
// the product spawns runs at this run's own priority (tests/helpers/unclampedQos.ts).
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

/**
 * Intent (FORK-1053): a fresh home's personal-workspace step stops running
 * `git add` on the copied design skill's two hundred files, so a new
 * workspace keeps that copy on disk and out of its history. The seed reads
 * the real checkout, which is the dev self-source, so the copy is the
 * design skill the app ships.
 */
const REPO_ROOT = join(__dirname, "../../..");
const DESIGN_SOURCE = join(REPO_ROOT, ".claude", "skills", DESIGN_SKILL_ID);
const DESIGN_DIR = join(WORKSPACE_SKILLS_DIR, DESIGN_SKILL_ID);
/** Git names paths with `/` on every system. */
const DESIGN_PREFIX = `.claude/skills/${DESIGN_SKILL_ID}/`;
/** A file the seed copies byte for byte, unlike a `.md` it renders. */
const TOKENS = join("tokens", "colors.css");
const EDITED_TOKENS = ":root { --accent: red; }\n";

const fresh = () => join(scratchDir("infinitary-design-history-"), "personal");

async function tracked(dir: string): Promise<string[]> {
  return (await git(dir, ["ls-files"])).split("\n").filter(Boolean);
}

/** A commit made outside the app, such as an earlier app version's. */
async function commitAs(dir: string, message: string, path: string): Promise<void> {
  await git(dir, ["add", "-A", "--", path]);
  await git(dir, ["-c", "user.name=t", "-c", "user.email=t@localhost", "commit", "-qm", message]);
}

function filesUnder(root: string): string[] {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

describe("the design skill in a personal workspace's history", () => {
  it("a workspace the seed creates keeps the design skill on disk and out of its history", async () => {
    const dir = fresh();
    await seedPersonalWorkspace({ dir, skillsSourceDir: REPO_ROOT });

    expect(filesUnder(join(dir, DESIGN_DIR))).toHaveLength(filesUnder(DESIGN_SOURCE).length);
    const files = await tracked(dir);
    expect(files.filter((path) => path.startsWith(DESIGN_PREFIX))).toEqual([]);
    expect(files).toContain("AGENTS.md");
    expect(files).toContain(".claude/skills/personal-panel/SKILL.md");
    expect(await git(dir, ["status", "--porcelain"])).toBe("");
  });

  it("a turn's commit leaves the design skill out, an edited copy included", async () => {
    const dir = fresh();
    await seedPersonalWorkspace({ dir, skillsSourceDir: REPO_ROOT });
    writeFileSync(join(dir, DESIGN_DIR, TOKENS), EDITED_TOKENS);
    mkdirSync(join(dir, "open-prs"));
    writeFileSync(join(dir, "open-prs", "panel.tsx"), "export default function Panel() {}\n");

    const turn = await commitWorkspace(dir, "Add the open pull requests panel.");

    expect(turn.paths).toEqual(["open-prs/panel.tsx"]);
    expect((await tracked(dir)).filter((path) => path.startsWith(DESIGN_PREFIX))).toEqual([]);
  });

  it("a later seed restores the design skill and commits the rest of its heal", async () => {
    const dir = fresh();
    await seedPersonalWorkspace({ dir, skillsSourceDir: REPO_ROOT });
    // The contract an earlier app version committed, which this seed replaces.
    writeFileSync(join(dir, "AGENTS.md"), "An earlier app's contract.\n");
    await commitAs(dir, "earlier contract", "AGENTS.md");
    writeFileSync(join(dir, DESIGN_DIR, TOKENS), EDITED_TOKENS);
    rmSync(join(dir, DESIGN_DIR, "readme.md"));
    const logs: string[] = [];

    await seedPersonalWorkspace({
      dir,
      skillsSourceDir: REPO_ROOT,
      log: (line) => logs.push(line),
    });

    expect(readFileSync(join(dir, DESIGN_DIR, TOKENS))).toEqual(
      readFileSync(join(DESIGN_SOURCE, TOKENS)),
    );
    expect(filesUnder(join(dir, DESIGN_DIR))).toHaveLength(filesUnder(DESIGN_SOURCE).length);
    expect(logs.filter((line) => line.includes("could not commit"))).toEqual([]);
    expect(await git(dir, ["log", "-1", "--format=%an", "--name-only"])).toBe(
      `${APP_GIT_NAME}\n\nAGENTS.md`,
    );
    expect(await git(dir, ["status", "--porcelain"])).toBe("");
  });

  it("a workspace an earlier build made keeps tracking the design skill and committing its heals", async () => {
    // An earlier build's workspace: its design skill committed, no exclude line.
    const dir = fresh();
    await seedPersonalWorkspace({ dir, skillsSourceDir: REPO_ROOT });
    writeFileSync(join(dir, ".git", "info", "exclude"), "");
    writeFileSync(join(dir, DESIGN_DIR, TOKENS), EDITED_TOKENS);
    await commitAs(dir, "earlier design skill", DESIGN_DIR);
    const before = (await tracked(dir)).filter((path) => path.startsWith(DESIGN_PREFIX));
    expect(before).toHaveLength(filesUnder(DESIGN_SOURCE).length);

    await seedPersonalWorkspace({ dir, skillsSourceDir: REPO_ROOT });

    expect(await git(dir, ["log", "-1", "--format=%an", "--name-only"])).toBe(
      `${APP_GIT_NAME}\n\n${DESIGN_PREFIX}tokens/colors.css`,
    );
    expect((await tracked(dir)).filter((path) => path.startsWith(DESIGN_PREFIX))).toEqual(before);
    expect(await git(dir, ["status", "--porcelain"])).toBe("");
  });
});
