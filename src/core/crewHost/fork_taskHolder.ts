import { link, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { HostSeen } from "./fork_hostFolder";

/**
 * Which crew host holds a task's conversation (docs/helper/fork_crew-host.md):
 * the `holder` file in the task's `host/` folder names one process, by its
 * host, number and start. Two hosts on one conversation would write one outbox
 * and count its events twice, so a host opens a task only once this file is its
 * own.
 */
const holderSchema = z.object({
  host: z.string().min(1),
  pid: z.number().int().positive(),
  startedAt: z.string(),
});
export type TaskHolder = z.infer<typeof holderSchema>;

const HOLDER_FILE = "holder";

export async function readHolder(root: string): Promise<TaskHolder | null> {
  try {
    return holderSchema.parse(JSON.parse(await readFile(join(root, HOLDER_FILE), "utf8")));
  } catch {
    return null;
  }
}

const same = (one: TaskHolder, other: TaskHolder): boolean =>
  one.host === other.host && one.pid === other.pid && one.startedAt === other.startedAt;

/** Whether the process a holder names still works from its host's folder. */
export function holderLives(holder: TaskHolder, host: HostSeen): boolean {
  return host.pid === holder.pid && host.note?.startedAt === holder.startedAt;
}

export type Claim =
  /** `left`: an earlier host was gone without letting it go, so what it ran was cut. */
  { claimed: true; left: boolean } | { claimed: false; by: TaskHolder };

/**
 * Takes the task for `me`, from nobody or from a holder that is gone. The app
 * orders a task's open of one host at a time, so no two hosts ever race to
 * take a gone holder's file away.
 */
export async function claimTask(
  root: string,
  me: TaskHolder,
  lives: (holder: TaskHolder) => Promise<boolean>,
): Promise<Claim> {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const file = join(root, HOLDER_FILE);
  const mine = `${file}.${me.pid}.next`;
  await writeFile(mine, `${JSON.stringify(me)}\n`, { mode: 0o600 });
  let left = false;
  try {
    for (;;) {
      try {
        // A link appears whole or not at all, and never over one that is there.
        await link(mine, file);
        return { claimed: true, left };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
      const by = await readHolder(root);
      if (by && same(by, me)) return { claimed: true, left };
      if (by && (await lives(by))) return { claimed: false, by };
      left = true;
      await rm(file, { force: true });
    }
  } finally {
    await rm(mine, { force: true });
  }
}

/** Lets the task go for the next host; a file that is not `me`'s stays. */
export async function unclaimTask(root: string, me: TaskHolder): Promise<void> {
  const held = await readHolder(root);
  if (held && same(held, me)) await rm(join(root, HOLDER_FILE), { force: true });
}
