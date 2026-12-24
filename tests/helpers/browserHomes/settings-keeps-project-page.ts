import { join } from "node:path";
import { openDatabase } from "../../../src/core/storage/db";
import { seedProject } from "../../../src/core/workspace/seedProject";
import type { HomeRead } from "../browserFreshHome";

type Input = { name: string; key: string };

/** The window sends no read with arguments for this home. */
export const asked: HomeRead[] = [];

/** One project adopted from a folder on this computer, whose page Settings -> Projects opens. */
export default function seed(userDataDir: string, { name, key }: Input): void {
  const db = openDatabase(userDataDir);
  try {
    seedProject(db, {
      id: `repo-${name}`,
      name,
      path: join(userDataDir, name),
      setupKind: "adopt",
      key,
    });
  } finally {
    db.close();
  }
}
