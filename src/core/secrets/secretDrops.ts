import { execFile } from "node:child_process";
import { type FSWatcher, watch } from "node:fs";
import { chmod, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { hostEnv } from "../hostEnv";
import { hostPlatform } from "../platform";
import { partialName } from "./dropRead";

/**
 * The folder where the captain drops a file to answer a waiting ask
 * (docs/secrets.md, "Answering with a file"): `<root>/<ask>/`, made at 0700
 * while the ask waits, watched only then, scanned once when it opens and
 * removed when the ask ends. The root is kept out of Time Machine and
 * Spotlight. This only names files that appear; `SecretAsks` reads them.
 * `SecretsSettings` owns it.
 */
export class SecretDrops {
  private readonly watchers = new Map<string, FSWatcher>();
  private excluded = false;
  /** Paths already handed over, so one landing seen twice is read once. */
  private readonly seen = new Map<string, Set<string>>();

  constructor(
    private readonly root: string,
    private readonly found: (ask: string, path: string) => void,
  ) {}

  /** The folder of an ask, by the ask's book key. */
  folder(ask: string): string {
    return join(this.root, ask.replace(/[^A-Za-z0-9._-]/g, "_"));
  }

  /** Whether an ask's folder is open. */
  isOpen(ask: string): boolean {
    return this.watchers.has(ask);
  }

  /** Makes the folder and starts watching it; scans what is already there once. */
  async open(ask: string): Promise<string> {
    const dir = this.folder(ask);
    if (this.watchers.has(ask)) return dir;
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    await chmod(this.root, 0o700);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await chmod(dir, 0o700);
    await this.exclude();
    const watcher = watch(dir, () => void this.scan(ask));
    watcher.on("error", () => undefined);
    this.watchers.set(ask, watcher);
    await this.scan(ask);
    return dir;
  }

  /** Hands over what is in the folder again, as after storage opened or a refused file was changed. */
  async rescan(ask: string): Promise<void> {
    this.seen.delete(ask);
    if (this.watchers.has(ask)) await this.scan(ask);
  }

  /** The ask ended: stop watching and remove its folder, whatever is left in it. */
  async close(ask: string): Promise<void> {
    this.watchers.get(ask)?.close();
    this.watchers.delete(ask);
    this.seen.delete(ask);
    await rm(this.folder(ask), { recursive: true, force: true }).catch(() => undefined);
    if (this.watchers.size === 0) {
      this.excluded = false;
      await rm(this.root, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /** Stops every watcher, leaving folders for the next start to scan. */
  stop(): void {
    for (const watcher of this.watchers.values()) watcher.close();
    this.watchers.clear();
  }

  private async scan(ask: string): Promise<void> {
    const names = await readdir(this.folder(ask)).catch(() => [] as string[]);
    const seen = this.seen.get(ask) ?? new Set<string>();
    this.seen.set(ask, seen);
    for (const name of names.sort()) {
      if (partialName(name) || seen.has(name)) continue;
      seen.add(name);
      this.found(ask, join(this.folder(ask), name));
    }
  }

  private async exclude(): Promise<void> {
    if (this.excluded) return;
    this.excluded = true;
    // Spotlight skips a folder holding this marker.
    await writeFile(join(this.root, ".metadata_never_index"), "", { mode: 0o600 }).catch(
      () => undefined,
    );
    if (hostPlatform() !== "darwin") return;
    // A sticky exclusion needs no administrator and can take ten seconds on a
    // busy Mac, so it is never awaited: the card must not wait for it. A file
    // sits in the folder for well under a second, and a failure only leaves
    // the folder in a backup.
    execFile("tmutil", ["addexclusion", this.root], { env: hostEnv() }, () => undefined);
  }
}
