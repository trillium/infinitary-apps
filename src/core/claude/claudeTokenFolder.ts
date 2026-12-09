import { chmod, lstat, readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type {
  ClaudeTokenFolderView,
  ClaudeTokenRoute,
  TokenPassReason,
} from "@shared/claudeTokenFolder";
import { parseSetupToken, setupTokenDigest, setupTokenRoute } from "./claudeSetupToken";
import type { PoolToken } from "./claudeTokenPool";

/**
 * Claude setup tokens a person already keeps in one folder on this Mac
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
  /** The same files by name and plain reason, for Settings; a log line never carries these. */
  passed: PassedFile[];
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
  } catch {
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
    } catch {
      scan.passed.push({ name, reason: "not-file" });
    }
  }
  return scan;
}

type Configured = { folder: string; explicit: boolean };

let configured: Configured | undefined;

/**
 * Names the folder a run reads (its settings file's `claudeTokenFolder`), or
 * clears it with undefined. A folder named here is not replaced by the
 * default (`adoptDefaultTokenFolder`).
 */
export function configureClaudeTokenFolder(folder: string | undefined): void {
  configured = folder ? { folder, explicit: true } : undefined;
}

/**
 * The folder every Mac has by default, unless a settings file named another:
 * called as the core starts, so a Dock launch reads the person's tokens
 * without asking their shell.
 */
export function adoptDefaultTokenFolder(home: string = homedir()): void {
  if (configured?.explicit) return;
  configured = { folder: defaultTokenFolder(home), explicit: false };
}

/** The folder in use, for a line that says where tokens come from. */
export function claudeTokenFolder(): string | undefined {
  return configured?.folder;
}

/** The folder accounts are adopted from: a run's named folder, or the default. */
export function adoptedTokenFolder(): string {
  return claudeTokenFolder() ?? defaultTokenFolder();
}

/** Whether a run's settings named the folder, rather than the default one. */
export function claudeTokenFolderIsNamed(): boolean {
  return configured?.explicit === true;
}

/** What `describeTokenFolder` reads besides the folder; stand-ins for tests. */
export type TokenFolderInputs = FolderDeps & {
  /** The environment whose `CLAUDE_CODE_OAUTH_TOKEN` is reported as set (a launch never uses it: `claudeEnvFor` strips it). */
  env?: NodeJS.ProcessEnv;
  /** Whether a guided add can start (the Claude client is installed and this is not Windows). */
  canAdd?: boolean;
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
  const folder = configured?.folder ?? defaultTokenFolder();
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
      return { account: entry.account, token };
    }),
  );
  const route: ClaudeTokenRoute = setupTokenRoute() === "none" ? "sign-in" : "run-settings";
  const tokens = read
    .map((entry) => ({
      account: entry.account,
      ...(entry.token === undefined ? {} : { digest: setupTokenDigest(entry.token) }),
      health: entry.token === undefined ? ("unusable" as const) : ("usable" as const),
    }))
    .sort((a, b) => a.account.localeCompare(b.account));
  return {
    folder,
    folderSource: configured?.explicit ? "run-settings" : "default",
    exists,
    tokens,
    passedOver: scan.passed.map((file) => ({ ...file, fixable: file.reason === "open" })),
    route,
    terminalTokenSet: Boolean((inputs.env ?? process.env).CLAUDE_CODE_OAUTH_TOKEN?.trim()),
    canAdd: inputs.canAdd === true,
  };
}

/**
 * Makes a token file readable by its owner alone again: only a file this scan
 * passed over for being open, so a link or a file another person owns is never
 * touched. Returns whether it was changed.
 */
export async function makeTokenFilePrivate(name: string, deps: FolderDeps = {}): Promise<boolean> {
  const folder = configured?.folder ?? defaultTokenFolder();
  const scan = await scanTokenFolder(folder, deps);
  if (!scan.passed.some((file) => file.name === name && file.reason === "open")) return false;
  try {
    await chmod(join(folder, name), 0o600);
  } catch {
    return false;
  }
  return true;
}
