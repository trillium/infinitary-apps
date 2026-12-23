import { spawn } from "node:child_process";
import { type FSWatcher, watch } from "node:fs";
import { chmod, mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { hostEnv } from "../hostEnv";
import { hostPlatform } from "../platform";
import { partialName } from "./dropRead";

/**
 * The folder where the captain drops a file to answer a waiting ask
 * (docs/secrets.md, "Answering with a file"): `<root>/<ask>/`, made at 0700
 * while the ask waits, watched only then, scanned once when it opens and
 * removed when the ask ends. The root is kept out of Time Machine and
 * Spotlight, and kept (empty) between asks. This only names files that appear;
 * `SecretAsks` reads them.
 * `SecretsSettings` owns it.
 */
export class SecretDrops {
  private readonly watchers = new Map<string, FSWatcher>();
  /** One opening per ask: two overlapping opens would each make a watcher, and the first would never close. */
  private readonly opening = new Map<string, Promise<string>>();
  private excluded = false;
  private stopped = false;
  /**
   * Files already handed over, by name with size and time, so one landing seen
   * twice is read once while the same name dropped again, changed, is read again.
   */
  private readonly seen = new Map<string, Set<string>>();

  constructor(
    private readonly root: string,
    private readonly found: (ask: string, path: string) => void,
  ) {}

  /** The folder of an ask, by the ask's book key. */
  folder(ask: string): string {
    return join(this.root, ask.replace(/[^A-Za-z0-9._-]/g, "_"));
  }

  /** Makes the folder and starts watching it; scans what is already there once. */
  open(ask: string): Promise<string> {
    if (this.watchers.has(ask)) return Promise.resolve(this.folder(ask));
    let opening = this.opening.get(ask);
    if (!opening) {
      opening = this.makeOpen(ask).finally(() => this.opening.delete(ask));
      this.opening.set(ask, opening);
    }
    return opening;
  }

  private async makeOpen(ask: string): Promise<string> {
    const dir = this.folder(ask);
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    await chmod(this.root, 0o700);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await chmod(dir, 0o700);
    await this.exclude();
    // An opening still under way when the app closed would leave a watch nothing ends.
    if (this.stopped) return dir;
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
    // The empty root stays, so its exclusion is made once, not again for each ask.
  }

  /**
   * The app is closing: every watch ends, since one left open keeps the process
   * alive. The folders stay for the asks still waiting, which come back with
   * the next start.
   */
  stop(): void {
    this.stopped = true;
    for (const watcher of this.watchers.values()) watcher.close();
    this.watchers.clear();
  }

  private async scan(ask: string): Promise<void> {
    const names = await readdir(this.folder(ask)).catch(() => [] as string[]);
    const seen = this.seen.get(ask) ?? new Set<string>();
    this.seen.set(ask, seen);
    for (const name of names.sort()) {
      if (partialName(name)) continue;
      const path = join(this.folder(ask), name);
      const info = await stat(path).catch(() => undefined);
      const mark = `${name}:${info?.size}:${info?.mtimeMs}`;
      if (seen.has(mark)) continue;
      seen.add(mark);
      this.found(ask, path);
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
    // busy Mac, so it is never awaited: the card must not wait for it. Until it
    // lands, or if it fails, a file waiting in the folder can reach a backup.
    // Neither it nor a pipe to it holds the process, which may end first.
    const excluding = spawn("tmutil", ["addexclusion", this.root], {
      env: hostEnv(),
      stdio: "ignore",
    });
    excluding.on("error", () => undefined);
    excluding.unref();
  }
}
