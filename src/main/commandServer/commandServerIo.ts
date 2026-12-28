import { constants } from "node:fs";
import { type FileHandle, lstat, mkdir, open, readFile, stat } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { z } from "zod";

/**
 * The file protocol Talon's command client speaks, as Pokey's command server
 * and AndreasArvidsson's talon-rpc define it (docs/talon-door.md): a folder
 * in the temp folder holds `request.json`, which Talon writes before it
 * presses Command-Shift-F17, and `response.json`, which the app writes.
 */
export const COMMAND_SERVER_NAME = "infinitary-command-server";

/** The oldest a request file may be, by its modified time, and still run. */
export const REQUEST_MAX_AGE_MS = 3_000;

export const commandRequestSchema = z.object({
  uuid: z.string(),
  commandId: z.string(),
  args: z.array(z.json()).default([]),
  returnCommandOutput: z.boolean().default(false),
  waitForFinish: z.boolean().default(false),
});
export type CommandRequest = z.infer<typeof commandRequestSchema>;

/** A request that cannot run, with its uuid when the file said one, so Talon is answered, not left to time out. */
export class RequestRefused extends Error {
  constructor(
    message: string,
    readonly uuid: string | null,
  ) {
    super(message);
  }
}

export type CommandResponse = {
  uuid: string;
  error: string | null;
  returnValue?: unknown;
  warnings: string[];
};

/**
 * The folder Talon's client writes in: its name and the user id, in the
 * temp folder that Python's `tempfile.gettempdir()` finds, which is `TMPDIR`,
 * then `TEMP`, then `TMP`, then the system's.
 */
export function communicationDir(
  env: NodeJS.ProcessEnv = process.env,
  name: string = COMMAND_SERVER_NAME,
): string {
  const uid = userInfo().uid;
  const suffix = uid >= 0 ? `-${uid}` : "";
  const temp = env.TMPDIR || env.TEMP || env.TMP || tmpdir();
  return join(temp, `${name}${suffix}`);
}

/**
 * Creates the folder for this user alone and refuses one that another user, a
 * link or a shared folder could write in: whoever can write a request there
 * can press a button of the window. Windows has no user id or write bits to read.
 */
export async function initializeCommunicationDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const stats = await lstat(dir);
  const uid = userInfo().uid;
  if (
    !stats.isDirectory() ||
    stats.isSymbolicLink() ||
    (uid >= 0 && (stats.mode & (constants.S_IWGRP | constants.S_IWOTH) || stats.uid !== uid))
  )
    throw new Error(`Refusing to use ${dir}: another user or a link could write there`); // i18n-exempt: written for Talon's log, never shown in the window
}

/** One request and its response, through the files of one folder. */
export class CommandServerIo {
  private response: FileHandle | null = null;
  private readonly requestPath: string;
  private readonly responsePath: string;

  constructor(
    private readonly dir: string,
    private readonly now: () => number = Date.now,
  ) {
    this.requestPath = join(dir, "request.json");
    this.responsePath = join(dir, "response.json");
  }

  async initialize(): Promise<void> {
    await initializeCommunicationDir(this.dir);
    // Talon's client touches `signals/prePhrase` as a phrase begins; the folder is ours to make, as VS Code's server makes it.
    await initializeCommunicationDir(join(this.dir, "signals"));
  }

  /** When Talon last touched the phrase-start signal, as a version; null when it never has. */
  async prePhraseVersion(): Promise<string | null> {
    try {
      return String((await stat(join(this.dir, "signals", "prePhrase"))).mtimeMs);
    } catch {
      return null;
    }
  }

  /**
   * Takes the response file, which Talon deletes after it reads one, so
   * a file still there means another request is being answered: that one
   * is never written over.
   */
  async prepareResponse(): Promise<void> {
    if (this.response) throw new Error("A response is already being written"); // i18n-exempt: written for Talon's log
    this.response = await open(this.responsePath, "wx");
  }

  async readRequest(): Promise<CommandRequest> {
    const stats = await stat(this.requestPath);
    const text = await readFile(this.requestPath, "utf8");
    const parsed = commandRequestSchema.safeParse(JSON.parse(text));
    if (!parsed.success) {
      const said = z.object({ uuid: z.string() }).safeParse(JSON.parse(text));
      throw new RequestRefused(
        "The request file is not a command request", // i18n-exempt: written for Talon's log
        said.success ? said.data.uuid : null,
      );
    }
    if (Math.abs(stats.mtimeMs - this.now()) > REQUEST_MAX_AGE_MS)
      throw new RequestRefused(
        "The request file is older than 3 seconds, so nothing ran", // i18n-exempt: written for Talon's log
        parsed.data.uuid,
      );
    return parsed.data;
  }

  /** One line with a trailing newline, so Talon reads again until it sees the newline. */
  async writeResponse(response: CommandResponse): Promise<void> {
    if (!this.response) throw new Error("No response is being written"); // i18n-exempt: written for Talon's log
    await this.response.write(`${JSON.stringify(response)}\n`);
  }

  async closeResponse(): Promise<void> {
    const handle = this.response;
    this.response = null;
    await handle?.close();
  }
}
