import { createHash, randomUUID } from "node:crypto";
import {
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { holderAlive } from "../helper/lock";
import type { StoreLeaseRefusal } from "./claudeStoreLease";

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
 * gives way. A mark whose process is gone is removed by whoever reads it.
 */

const TASK = "task";
/** How often a client or a sign-in looks again whether the other process is done. */
const LOOK_MS = 50;

type Kind = "session" | "read";

const markOf = (kind: Kind): string => `${kind}-${process.pid}-${randomUUID()}`;
const pidOf = (name: string): number => Number(name.split("-")[1]);

/** The process a task's mark names, or none where no whole mark is. */
function taskPid(file: string): number | undefined {
  try {
    return Number(readFileSync(file, "utf8").trim()) || undefined;
  } catch {
    return undefined;
  }
}

/** Removes a gone process's task mark, and puts back one that took its place since it was read. */
function removeTask(file: string, gone: number): void {
  const aside = `${file}.${process.pid}-${randomUUID()}`;
  try {
    renameSync(file, aside);
    if (taskPid(aside) !== gone) linkSync(aside, file);
  } catch {
    // Another process removed it first.
  } finally {
    rmSync(aside, { force: true });
  }
}

export class SharedStores {
  /** The stores this process's own tasks hold now. */
  private readonly mine = new Set<string>();

  constructor(
    private readonly root: string,
    /** Has the live sessions other processes hold on a store write their records down now. */
    readonly mirror: (configDir: string) => Promise<void> = async () => {},
  ) {}

  /** Counts one live session of this process, once no other process rewrites the store. */
  async session(configDir: string): Promise<() => void> {
    const release = this.mark(configDir, "session");
    try {
      while (this.taskElsewhere(configDir)) await delay(LOOK_MS);
    } catch (error) {
      release();
      throw error;
    }
    return release;
  }

  /** Counts one model list read, or refuses while another process rewrites the store. */
  tryRead(configDir: string): (() => void) | undefined {
    const release = this.mark(configDir, "read");
    if (!this.taskElsewhere(configDir)) return release;
    release();
    return undefined;
  }

  /** Claims the store for a task that gives way to every live client and every other task. */
  tryTask(configDir: string): { done: () => void } | { refusal: StoreLeaseRefusal } {
    const done = this.claim(configDir);
    if (!done) return { refusal: "store_busy" };
    if (this.clientsElsewhere(configDir).length === 0) return { done };
    done();
    return { refusal: "session_active" };
  }

  /** Claims the store for a sign-in or sign-out, which waits for other tasks and list reads alone. */
  async task(configDir: string): Promise<() => void> {
    let done = this.claim(configDir);
    while (!done) {
      await delay(LOOK_MS);
      done = this.claim(configDir);
    }
    while (this.clientsElsewhere(configDir).some((name) => name.startsWith("read-")))
      await delay(LOOK_MS);
    return done;
  }

  private dirOf(configDir: string): string {
    const dir = join(this.root, createHash("sha256").update(configDir).digest("hex").slice(0, 16));
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    return dir;
  }

  private mark(configDir: string, kind: Kind): () => void {
    const file = join(this.dirOf(configDir), markOf(kind));
    writeFileSync(file, "", { mode: 0o600 });
    return () => rmSync(file, { force: true });
  }

  /** The one task's mark, taken whole or not at all. */
  private claim(configDir: string): (() => void) | undefined {
    const dir = this.dirOf(configDir);
    const file = join(dir, TASK);
    if (this.taskElsewhere(configDir)) return undefined;
    const next = join(dir, `.${process.pid}-${randomUUID()}`);
    writeFileSync(next, `${process.pid}\n`, { mode: 0o600 });
    try {
      linkSync(next, file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") return undefined;
      throw error;
    } finally {
      rmSync(next, { force: true });
    }
    this.mine.add(file);
    return () => {
      this.mine.delete(file);
      rmSync(file, { force: true });
    };
  }

  /** Whether another process rewrites the store now; this process's own task is its lease's to tell. */
  private taskElsewhere(configDir: string): boolean {
    const file = join(this.dirOf(configDir), TASK);
    const pid = taskPid(file);
    if (pid === undefined || this.mine.has(file)) return false;
    // One with this process's number that it does not hold is an earlier process's.
    if (pid !== process.pid && holderAlive(file, pid)) return true;
    removeTask(file, pid);
    return false;
  }

  private clientsElsewhere(configDir: string): string[] {
    const dir = this.dirOf(configDir);
    return readdirSync(dir).filter((name) => {
      if (!/^(session|read)-/.test(name)) return false;
      const pid = pidOf(name);
      if (pid === process.pid) return false;
      if (holderAlive(join(dir, name), pid)) return true;
      rmSync(join(dir, name), { force: true });
      return false;
    });
  }
}

/** Where a data folder's processes keep their marks. */
export const sharedStoresDir = (dataDir: string): string => join(dataDir, "claude-store-leases");

/** Drops what a process that is gone still marks, before its number is another program's. */
export function forgetStoreMarks(dataDir: string, pid: number): void {
  if (pid === process.pid) return;
  const root = sharedStoresDir(dataDir);
  let stores: string[] = [];
  try {
    stores = readdirSync(root);
  } catch {
    // No store was ever shared in this data folder.
  }
  for (const store of stores)
    for (const name of readdirSync(join(root, store)))
      if (pidOf(name) === pid) rmSync(join(root, store, name), { force: true });
}
