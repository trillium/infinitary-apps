import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { openDatabase } from "../../../src/core/storage/db";
import { seedProject } from "../../../src/core/workspace/seedProject";
import type { HomeRead } from "../browserFreshHome";

type Input = { name: string; key: string };

/** The window sends no read with arguments for this home. */
export const asked: HomeRead[] = [];

/**
 * One project adopted from a folder on this computer whose approved address is
 * a bare repository beside it, as tests/e2e/workspace-inference.spec.ts's
 * project-policy journey sets it up before it opens the project's page.
 */
export default function seed(userDataDir: string, { name, key }: Input): void {
  const folder = join(userDataDir, name);
  const origin = join(userDataDir, `${name}-origin.git`);
  const git = (...args: string[]) => execFileSync("git", args, { stdio: "pipe" });
  git("init", "--initial-branch=main", folder);
  git("init", "--bare", "--initial-branch=main", origin);
  git("-C", folder, "remote", "add", "origin", origin);
  const db = openDatabase(userDataDir);
  try {
    seedProject(db, {
      id: `repo-${name}`,
      name,
      path: folder,
      setupKind: "adopt",
      origin,
      key,
    });
  } finally {
    db.close();
  }
}
