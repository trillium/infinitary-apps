import { randomBytes } from "node:crypto";
import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { writePrivate } from "../devices/identity";
import { folderHolder, lockFolder } from "../helper/lock";

/**
 * A crew host's own folder, `hosts/<id>/` in the data folder
 * (docs/helper/fork_crew-host.md): everything a process of the app empties at
 * its start, such as its shells' keys, its Secrets runs and its artifact
 * pieces, one folder per host, so no host's start takes away what another's
 * crew still uses. A host empties only its own; the app alone removes the
 * folder of one that is gone.
 */

/** A build of the app, by the folder it runs from: two folders are two builds. */
const buildSchema = z.object({
  folder: z.string().min(1),
  version: z.string(),
  commit: z.string().nullable(),
});
export type HostBuild = z.infer<typeof buildSchema>;

export const sameBuild = (one: HostBuild, other: HostBuild): boolean =>
  one.folder === other.folder && one.version === other.version && one.commit === other.commit;

const noteSchema = z.object({
  version: z.literal(1),
  id: z.string(),
  pid: z.number().int().positive(),
  /** With `pid`, which process wrote this: a number alone comes back to another one. */
  startedAt: z.string(),
  build: buildSchema,
  /** The highest run number it has heard, kept so a host that crashed still refuses an older app. */
  run: z.number().int().nonnegative(),
  /** It ended holding nothing. Absent while it runs, and after a crash, which its job starts again. */
  endedAt: z.string().optional(),
});
export type HostNote = z.infer<typeof noteSchema>;

const HOST_ID = /^[0-9a-f]{12}$/;
const NOTE_FILE = "host.json";

export const newHostId = (): string => randomBytes(6).toString("hex");

export const hostsDir = (dataDir: string): string => join(dataDir, "hosts");

export function hostPlaces(dir: string) {
  return {
    /** Where the app dials it (`openLocalDoor`). */
    door: join(dir, "door"),
    taskChannel: join(dir, "task-channel"),
    gitEndpoint: join(dir, "git-endpoint"),
    secretRuns: join(dir, "secret-runs"),
    artifacts: join(dir, "artifacts"),
    shellGroups: join(dir, "shell-groups.json"),
    /** Chromium's own files; open before this process can empty anything, so never emptied. */
    chromium: join(dir, "chromium"),
    log: join(dir, "host.log"),
    job: join(dir, "job.plist"),
  };
}

/** What only the process that made it can answer for, so a start empties it. */
const EMPTIED_AT_START = [
  "door",
  "taskChannel",
  "gitEndpoint",
  "secretRuns",
  "artifacts",
  "shellGroups",
] as const;

async function readNote(dir: string): Promise<HostNote | null> {
  try {
    return noteSchema.parse(JSON.parse(await readFile(join(dir, NOTE_FILE), "utf8")));
  } catch {
    return null;
  }
}

/** A host's folder as another process reads it. */
export type HostSeen = {
  id: string;
  dir: string;
  note: HostNote | null;
  /** The process working from it now, or null. */
  pid: number | null;
};

export async function seeHost(dataDir: string, id: string): Promise<HostSeen> {
  const dir = join(hostsDir(dataDir), id);
  return { id, dir, note: await readNote(dir), pid: folderHolder(dir) };
}

export async function seeHosts(dataDir: string): Promise<HostSeen[]> {
  const entries = await readdir(hostsDir(dataDir), { withFileTypes: true }).catch(ifMissing([]));
  return Promise.all(
    entries
      .filter((entry) => entry.isDirectory() && HOST_ID.test(entry.name))
      .map((entry) => seeHost(dataDir, entry.name)),
  );
}

/** What a read of a file or folder that is not there answers; any other failure stays one. */
export const ifMissing =
  <T>(none: T) =>
  (error: unknown): T => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return none;
    throw error;
  };

/** The folder as the host that works from it holds it. */
export class HostFolder {
  readonly places: ReturnType<typeof hostPlaces>;

  private constructor(
    readonly dir: string,
    private note: HostNote,
    private readonly unlock: () => void,
  ) {
    this.places = hostPlaces(dir);
  }

  /** Takes the folder and empties what an earlier process left in it; refused while that one lives. */
  static async open(
    dir: string,
    id: string,
    build: HostBuild,
    now = new Date(),
  ): Promise<HostFolder> {
    const unlock = lockFolder(dir);
    const places = hostPlaces(dir);
    for (const place of EMPTIED_AT_START) await rm(places[place], { recursive: true, force: true });
    const note: HostNote = {
      version: 1,
      id,
      pid: process.pid,
      startedAt: now.toISOString(),
      build,
      run: (await readNote(dir))?.run ?? 0,
    };
    const folder = new HostFolder(dir, note, unlock);
    folder.write(note);
    return folder;
  }

  get id(): string {
    return this.note.id;
  }

  get startedAt(): string {
    return this.note.startedAt;
  }

  get build(): HostBuild {
    return this.note.build;
  }

  /** The highest run number heard so far. */
  get run(): number {
    return this.note.run;
  }

  /** Whether the app that says `run` is the one to answer: never one older than the newest heard. */
  hears(run: number): boolean {
    if (run < this.note.run) return false;
    if (run > this.note.run) this.write({ ...this.note, run });
    return true;
  }

  /** The host ends for good: the app opens nothing more in it, and removes the folder once its process is gone. */
  ends(now = new Date()): void {
    this.write({ ...this.note, endedAt: now.toISOString() });
  }

  close(): void {
    this.unlock();
  }

  private write(note: HostNote): void {
    writePrivate(join(this.dir, NOTE_FILE), `${JSON.stringify(note)}\n`);
    this.note = note;
  }
}
