import { chmod, lstat, readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import type {
  ClaudeTokenFolderView,
  ClaudeTokenRoute,
  TokenPassReason,
} from "@shared/claudeTokenFolder";
import { hostPlatform } from "../platform";
import { parseSetupToken, setupTokenDigest, setupTokenRoute } from "./claudeSetupToken";
import type { PoolToken } from "./claudeTokenPool";

/**
 * Claude setup tokens a person already keeps in one folder on this computer
 * (docs/claude-client.md, "A folder of setup tokens"). Each file there named
 * `<account>.token`, owned by the person and readable by nobody else, is its
 * own Claude account (`setupTokenAccounts.ts`), so nothing here picks one.
 *
 * A file that is not the person's own, is open to the group or the world, is
 * a link, is empty or holds no token (a `.bak` or `.new` copy never matches
 * the name) is passed over and named in Settings, never read further. A token
 * value never leaves this module.
 */

/** Where the person's tokens are when no settings file says: beside their other tool configuration. */
export const DEFAULT_TOKEN_FOLDER_PARTS = [".config", "claude-tokens"] as const;

const TOKEN_FILE = /^([^.][^/\\]*)\.token$/;
/** A name that ends in `.token` but is not a token's (a hidden file): said in Settings, never read. A `.bak` or `.new` copy is left unsaid, since it is meant to be ignored. */
const TOKEN_LIKE = /\.token$/;

export type PassedFile = { name: string; reason: TokenPassReason };

export type TokenFolderScan = {
  tokens: PoolToken[];
  /** The files named like a token that were passed over, by name and plain reason, for Settings. */
  passed: PassedFile[];
  /** The folder or a file in it could not be read, so the scan says nothing of what is there. */
  unreadable?: boolean;
};

type FolderDeps = {
  /** The owner a token file must have; a stand-in for tests. */
  uid?: number | undefined;
};

export function defaultTokenFolder(home: string = homedir()): string {
  return join(home, ...DEFAULT_TOKEN_FOLDER_PARTS);
}

/** The usable token files in a folder, in name order; a folder that is not there holds none. */
export async function scanTokenFolder(
  folder: string,
  deps: FolderDeps = {},
): Promise<TokenFolderScan> {
  const uid = "uid" in deps ? deps.uid : process.getuid?.();
  const scan: TokenFolderScan = { tokens: [], passed: [] };
  let names: string[];
  try {
    names = (await readdir(folder)).sort();
  } catch (error) {
    // A folder that is not there holds none; one that could not be read says
    // nothing about its files, so no adopt may treat it as empty.
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") scan.unreadable = true;
    return scan;
  }
  for (const name of names) {
    const account = TOKEN_FILE.exec(name)?.[1];
    if (account === undefined) {
      if (TOKEN_LIKE.test(name)) scan.passed.push({ name, reason: "bad-name" });
      continue;
    }
    const file = join(folder, name);
    try {
      const info = await lstat(file);
      if (info.isSymbolicLink()) {
        scan.passed.push({ name, reason: "link" });
      } else if (!info.isFile()) {
        scan.passed.push({ name, reason: "not-file" });
      } else if (uid !== undefined && info.uid !== uid) {
        scan.passed.push({ name, reason: "not-own" });
      } else if ((info.mode & 0o077) !== 0) {
        scan.passed.push({ name, reason: "open" });
      } else scan.tokens.push({ account, file });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") scan.unreadable = true;
      scan.passed.push({ name, reason: "not-file" });
    }
  }
  return scan;
}

let configured: string | undefined;

/** Names the folder a run reads (its settings file's `claudeTokenFolder`), or clears it. */
export function configureClaudeTokenFolder(folder: string | undefined): void {
  configured = folder;
}

/** The folder accounts come from: a run's named folder, or the default beside the person's tool configuration. */
export function adoptedTokenFolder(): string {
  return configured ?? defaultTokenFolder();
}

/**
 * The folder this computer adopts accounts from, the home and a computer that
 * runs work alike, or undefined where it adopts none: a run from source, which
 * must not take the person's own tokens, and Windows, where Claude Code never
 * receives the descriptor a token file is handed on.
 */
export function installedTokenFolder(
  packaged: boolean,
  platform: NodeJS.Platform = hostPlatform(),
): string | undefined {
  return packaged && platform !== "win32" ? adoptedTokenFolder() : undefined;
}

/** What `describeTokenFolder` reads besides the folder; stand-ins for tests. */
export type TokenFolderInputs = FolderDeps & {
  /** The environment whose `CLAUDE_CODE_OAUTH_TOKEN` is reported as set (a launch never uses it: `claudeEnvFor` strips it). */
  env?: NodeJS.ProcessEnv;
  /** Whether a guided add can start (the Claude client is installed and this is not Windows). */
  canAdd?: boolean;
  /** What the account row serving a file says: its name, login and state. */
  rowOf?: (file: string) => TokenRowFacts | undefined;
};

/** The row facts a view adds to a file, as `setupTokenAccounts.ts` reads them. */
export type TokenRowFacts = {
  name: string;
  login?: string;
  viaTurn: boolean;
  warning: boolean;
  unused: boolean;
  paused: boolean;
};

/**
 * What Settings shows: the folder, each token's health and digest, the files
 * passed over and why, and whether a run's settings name a token ahead of
 * these accounts. It reads the folder afresh. A value is read only to be
 * checked and digested; it never leaves this function.
 */
export async function describeTokenFolder(
  inputs: TokenFolderInputs = {},
): Promise<ClaudeTokenFolderView> {
  const folder = adoptedTokenFolder();
  const scan = await scanTokenFolder(folder, inputs);
  let exists = true;
  try {
    await readdir(folder);
  } catch {
    exists = false;
  }
  const read = await Promise.all(
    scan.tokens.map(async (entry) => {
      let token: string | undefined;
      try {
        token = parseSetupToken(await readFile(entry.file, "utf8"));
      } catch {
        token = undefined;
      }
      return { account: entry.account, file: basename(entry.file), token };
    }),
  );
  const route: ClaudeTokenRoute = setupTokenRoute() === "none" ? "sign-in" : "run-settings";
  const tokens = read
    .map((entry) => ({
      account: entry.account,
      ...rowFacts(inputs.rowOf?.(entry.file)),
      ...(entry.token === undefined ? {} : { digest: setupTokenDigest(entry.token) }),
      health: entry.token === undefined ? ("unusable" as const) : ("usable" as const),
      // Each file is its own account: an older view's in-use and pin columns stay empty.
      inUse: false,
      pinned: false,
    }))
    .sort((a, b) => a.account.localeCompare(b.account));
  return {
    folder,
    folderSource: configured ? "run-settings" : "default",
    exists,
    tokens,
    passedOver: scan.passed.map((file) => ({ ...file, fixable: file.reason === "open" })),
    route,
    pinnedUnusable: false,
    terminalTokenSet: Boolean((inputs.env ?? process.env).CLAUDE_CODE_OAUTH_TOKEN?.trim()),
    canAdd: inputs.canAdd === true,
  };
}

function rowFacts(row: TokenRowFacts | undefined) {
  if (!row) return {};
  return {
    name: row.name,
    ...(row.login ? { login: row.login } : {}),
    ...(row.viaTurn ? { viaTurn: true as const } : {}),
    ...(row.warning ? { warning: true as const } : {}),
    ...(row.unused ? { unused: true as const } : {}),
    ...(row.paused ? { paused: true as const } : {}),
  };
}

/**
 * Makes a token file readable by its owner alone again: only a file this scan
 * passed over for being open, so a link or a file another person owns is never
 * touched. Returns whether it was changed.
 */
export async function makeTokenFilePrivate(name: string, deps: FolderDeps = {}): Promise<boolean> {
  const folder = adoptedTokenFolder();
  const scan = await scanTokenFolder(folder, deps);
  if (!scan.passed.some((file) => file.name === name && file.reason === "open")) return false;
  try {
    await chmod(join(folder, name), 0o600);
  } catch {
    return false;
  }
  return true;
}
