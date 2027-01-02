import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { holderAlive } from "../helper/lock";
import type { StoreLeaseRefusal, StoreLeaseResult } from "./claudeStoreLease";

/**
 * The Claude stores' guard between the app and its crew hosts
 * (docs/helper/fork_crew-host.md): `claudeStoreLease.ts` counts one process's
 * clients, and both processes start clients on the same accounts. What each
 * holds of a store is a file in `claude-store-leases/<store>/`, named by the
 * process that wrote it, so a refresh token is never used by two at once and
 * no token passes between them.
 *
 * Each side writes its own mark before it reads the other's. Of two that start
 * together at least one then sees the other: a client waits, a background task
 * gives way. A mark whose process is gone is removed by whoever reads it, and
 * one still on its way off the disk holds another process up a moment longer,
 * never less.
 */

const TASK = "task";
/** How often a client or a sign-in looks again whether the other process is done. */
const LOOK_MS = 50;

type Kind = "session" | "read";

const markOf = (kind: Kind): string => `${kind}-${process.pid}-${randomUUID()}`;
const pidOf = (name: string): number => Number(name.split("-")[1]);

/** The process a task's mark names, or none where no whole mark is. */
async function taskPid(file: string): Promise<number | undefined> {
  try {
    return Number((await readFile(file, "utf8")).trim()) || undefined;
  } catch {
    return undefined;
  }
}

/** Removes a gone process's task mark, and puts back one that took its place since it was read. */
async function removeTask(file: string, gone: number): Promise<void> {
  const aside = `${file}.${process.pid}-${randomUUID()}`;
  try {
    await rename(file, aside);
    if ((await taskPid(aside)) !== gone) await link(aside, file);
  } catch {
    // Another process removed it first.
  } finally {
    await rm(aside, { force: true });
  }
}

export class SharedStores {
  /** The marks this process's own tasks hold, or are about to. */
  private readonly mine = new Set<string>();

  constructor(
    private readonly root: string,
    /** Has the live sessions other processes hold on a store write their records down now. */
    readonly mirror: (configDir: string) => Promise<void> = async () => {},
  ) {}

  /** Counts one live session of this process, once no other process rewrites the store. */
  async session(configDir: string): Promise<() => void> {
    const release = await this.mark(configDir, "session");
    try {
      while (await this.taskElsewhere(configDir)) await delay(LOOK_MS);
    } catch (error) {
      release();
      throw error;
    }
    return release;
  }

  /** Counts one model list read, or refuses while another process rewrites the store. */
  async tryRead(configDir: string): Promise<(() => void) | undefined> {
    const release = await this.mark(configDir, "read");
    if (!(await this.taskElsewhere(configDir))) return release;
    release();
    return undefined;
  }

  /** Claims the store for a task that gives way to every live client and every other task. */
  async tryTask(
    configDir: string,
  ): Promise<{ done: () => Promise<void> } | { refusal: StoreLeaseRefusal }> {
    const done = await this.claim(configDir);
    if (!done) return { refusal: "store_busy" };
    if ((await this.clientsElsewhere(configDir)).length === 0) return { done };
    await done();
    return { refusal: "session_active" };
  }

  /** Claims the store for a sign-in or sign-out, which waits for other tasks and list reads alone. */
  async task(configDir: string): Promise<() => Promise<void>> {
    let done = await this.claim(configDir);
    while (!done) {
      await delay(LOOK_MS);
      done = await this.claim(configDir);
    }
    while ((await this.clientsElsewhere(configDir)).some((name) => name.startsWith("read-")))
      await delay(LOOK_MS);
    return done;
  }

  private async dirOf(configDir: string): Promise<string> {
    const dir = join(this.root, createHash("sha256").update(configDir).digest("hex").slice(0, 16));
    await mkdir(dir, { recursive: true, mode: 0o700 });
    return dir;
  }

  private async mark(configDir: string, kind: Kind): Promise<() => void> {
    const file = join(await this.dirOf(configDir), markOf(kind));
    await writeFile(file, "", { mode: 0o600 });
    // One that could not be removed goes with this process, as any it leaves does.
    return () => void rm(file, { force: true }).catch(() => undefined);
  }

  /** The one task's mark, taken whole or not at all. */
  private async claim(configDir: string): Promise<(() => Promise<void>) | undefined> {
    const dir = await this.dirOf(configDir);
    const file = join(dir, TASK);
    if (await this.taskElsewhere(configDir)) return undefined;
    const next = join(dir, `.${process.pid}-${randomUUID()}`);
    await writeFile(next, `${process.pid}\n`, { mode: 0o600 });
    // Before the mark is there: a client here that reads it first would take it for a gone process's.
    this.mine.add(file);
    try {
      await link(next, file);
    } catch (error) {
      this.mine.delete(file);
      if ((error as NodeJS.ErrnoException).code === "EEXIST") return undefined;
      throw error;
    } finally {
      await rm(next, { force: true });
    }
    return async () => {
      await rm(file, { force: true });
      this.mine.delete(file);
    };
  }

  /** Whether another process rewrites the store now; this process's own task is its lease's to tell. */
  private async taskElsewhere(configDir: string): Promise<boolean> {
    const file = join(await this.dirOf(configDir), TASK);
    const pid = await taskPid(file);
    if (pid === undefined) return false;
    if (pid !== process.pid && holderAlive(file, pid)) return true;
    // One with this process's number that it does not hold is an earlier process's.
    if (pid !== process.pid || !this.mine.has(file)) await removeTask(file, pid);
    return false;
  }

  private async clientsElsewhere(configDir: string): Promise<string[]> {
    const dir = await this.dirOf(configDir);
    const others = (await readdir(dir)).filter(
      (name) => /^(session|read)-/.test(name) && pidOf(name) !== process.pid,
    );
    const live = others.filter((name) => holderAlive(join(dir, name), pidOf(name)));
    for (const name of others) if (!live.includes(name)) await rm(join(dir, name), { force: true });
    return live;
  }
}

/** What `claudeStoreLease.ts` counts of one store in this process. */
type CountedHere = { readers: number; writer: boolean; waiting: (() => void)[] };

/**
 * What `claudeStoreLease.ts` asks beside its own count. With no `stores`,
 * which is every process that shares none, each task runs as it would there.
 */
export const across = {
  stores: undefined as SharedStores | undefined,

  /** Counts a live session in both processes, once neither rewrites the store; the answer ends both counts. */
  async session(configDir: string, here: CountedHere): Promise<(() => void) | undefined> {
    for (;;) {
      while (here.writer) await new Promise<void>((resolve) => here.waiting.push(resolve));
      here.readers += 1;
      const leave = () => {
        here.readers = Math.max(0, here.readers - 1);
      };
      let elsewhere: (() => void) | undefined;
      try {
        elsewhere = await across.stores?.session(configDir);
      } catch (error) {
        leave();
        throw error;
      }
      const end = () => {
        elsewhere?.();
        leave();
      };
      // A sign-in here may have claimed the store while the other process was waited for.
      if (!here.writer) return end;
      end();
    }
  },

  async tryTask<T>(configDir: string, task: () => Promise<T>): Promise<StoreLeaseResult<T>> {
    if (!across.stores) return { ran: true, value: await task() };
    const claimed = await across.stores.tryTask(configDir);
    if ("refusal" in claimed) return { ran: false, refusal: claimed.refusal };
    try {
      return { ran: true, value: await task() };
    } finally {
      await claimed.done();
    }
  },

  async task<T>(configDir: string, task: () => Promise<T>): Promise<T> {
    if (!across.stores) return task();
    const done = await across.stores.task(configDir);
    try {
      return await task();
    } finally {
      await done();
    }
  },

  /** A model list read, which `stopped` refuses while the other process rewrites the store. */
  async read<T>(configDir: string, read: () => Promise<T>, stopped: () => Error): Promise<T> {
    if (!across.stores) return read();
    const release = await across.stores.tryRead(configDir);
    if (!release) throw stopped();
    try {
      return await read();
    } finally {
      release();
    }
  },
};

/** The other processes that start clients on these stores; none while the app has no crew host. */
export function shareStores(stores: SharedStores | undefined): void {
  across.stores = stores;
}

/** Where a data folder's processes keep their marks. */
export const sharedStoresDir = (dataDir: string): string => join(dataDir, "claude-store-leases");

/** Drops what a process that is gone still marks, before its number is another program's. */
export async function forgetStoreMarks(dataDir: string, pid: number): Promise<void> {
  if (pid === process.pid) return;
  const root = sharedStoresDir(dataDir);
  // No folder: no store was ever shared in this data folder.
  for (const store of await readdir(root).catch((): string[] => []))
    for (const name of await readdir(join(root, store)))
      if (pidOf(name) === pid) await rm(join(root, store, name), { force: true });
}
