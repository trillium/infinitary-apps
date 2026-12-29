import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { basename, isAbsolute, join } from "node:path";
import { ACCOUNT_LABEL_MAX } from "@shared/accounts";
import * as m from "@shared/i18n/messages.generated";
import { contractChange } from "../connection/contractChanges";
import { hostPlatform } from "../platform";
import { readClaudeAccess } from "./claudeAccess";
import { checkClaudeClient, compareVersions } from "./claudeCli";
import { OWN_FOLDER_PREFIX } from "./claudeTranscript";

/**
 * A computer adopted this Claude account from a setup-token file
 * (`setup-tokens-on-work.md`). The home and each computer need the build
 * that lists it: an older home is not told `setupToken`.
 */
export const SETUP_TOKENS = contractChange("setup-tokens-on-work");

/** The marker in an account's store: the file name only, never the token. */
export const SETUP_TOKEN_FILE = "setup-token.json";

export const TOKEN_SUFFIX = ".token";

/** A missing file refuses the open. A program that fails to answer does not. */
export class SetupTokenMissing extends Error {
  constructor() {
    super(m.accountsSetupTokenMissing());
    this.name = "SetupTokenMissing";
  }
}

/**
 * The oldest Claude Code that reads a setup-token file from descriptor 3.
 * Confirmed on the installed client 2.1.337: it sends the descriptor's
 * token as its Bearer credential. Anything older, or a client whose version
 * cannot be read, is refused rather than started with no token.
 */
export const DESCRIPTOR_CLIENT_FLOOR = "2.1.337";

/** The sentence a refused token shows: Windows is refused whatever its client's version, so updating cannot help there. */
export function setupTokenRefusalText(platform: NodeJS.Platform = hostPlatform()): string {
  return platform === "win32" ? m.accountsSetupTokenWindows() : m.accountsSetupTokenClient();
}

/** A setup token, from a file, program or pool, is refused when this client cannot be shown to read descriptor 3. */
export class SetupTokenClientTooOld extends Error {
  constructor(platform: NodeJS.Platform = hostPlatform()) {
    super(setupTokenRefusalText(platform));
    this.name = "SetupTokenClientTooOld";
  }
}

/**
 * Windows is refused too: the real client there, started as the session
 * starts it, never received the token from descriptor 3 (a hosted Windows
 * runner's request log stayed empty on 2.1.x while Linux's showed it), so a
 * token there would start a client signed out.
 */
export function clientReadsTokenDescriptor(
  version: string | undefined,
  platform: NodeJS.Platform = hostPlatform(),
): boolean {
  return (
    platform !== "win32" &&
    version !== undefined &&
    compareVersions(version, DESCRIPTOR_CLIENT_FLOOR) >= 0
  );
}

/** The installed client's version, or none when it is missing or did not say. */
export async function installedClientVersion(): Promise<string | undefined> {
  const check = await checkClaudeClient();
  return "version" in check ? check.version : undefined;
}

export function sameTokenEmail(left: string | undefined, right: string): boolean {
  return (
    left !== undefined && left.localeCompare(right, undefined, { sensitivity: "accent" }) === 0
  );
}

/** Stable across restarts, from the email in any letter case. */
export function setupTokenAccountId(email: string): string {
  return `acct_${createHash("sha256").update(email.toLowerCase()).digest("hex").slice(0, 12)}`;
}

export function setupTokenLabel(email: string): string {
  return email.slice(0, ACCOUNT_LABEL_MAX);
}

export function readSetupTokenMarker(
  accountDir: string,
): { file: string; loginFolder?: string } | undefined {
  const path = join(accountDir, SETUP_TOKEN_FILE);
  if (!existsSync(path)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as {
      file?: unknown;
      loginFolder?: unknown;
    };
    if (
      typeof parsed.file !== "string" ||
      basename(parsed.file) !== parsed.file ||
      !parsed.file.endsWith(TOKEN_SUFFIX)
    )
      return undefined;
    const loginFolder = parsed.loginFolder;
    return {
      file: parsed.file,
      ...(typeof loginFolder === "string" &&
      isAbsolute(loginFolder) &&
      basename(loginFolder).startsWith(OWN_FOLDER_PREFIX)
        ? { loginFolder }
        : {}),
    };
  } catch {
    return undefined;
  }
}

/**
 * The token a session for this account would hand the client.
 * A missing or empty file refuses the open: there is no other credential to fall back to.
 */
export function readAccountSetupToken(tokenDir: string, file: string): string {
  const name = basename(file);
  if (name !== file || !name.endsWith(TOKEN_SUFFIX)) throw new SetupTokenMissing();
  let text = "";
  try {
    text = readFileSync(join(tokenDir, name), "utf8").trim();
  } catch {
    throw new SetupTokenMissing();
  }
  if (!text) throw new SetupTokenMissing();
  return text;
}

/** What a session was given; every token, whatever its source, goes on descriptor 3. */
export type HandedToken = { token: string };

/** Reads the session's token. A missing file refuses; any other failure is no token. */
export async function readHandedToken(
  read: ((accountId: string) => Promise<HandedToken | undefined>) | undefined,
  accountId: string,
): Promise<HandedToken | undefined> {
  if (!read) return undefined;
  try {
    return await read(accountId);
  } catch (error) {
    if (error instanceof SetupTokenMissing || error instanceof SetupTokenClientTooOld) throw error;
    return undefined;
  }
}

/**
 * Whether a token command set up for Claude Code, by an organization or in
 * the person's Claude settings, serves a session in place of the account's
 * own token file (`accountSessionToken`'s `commandSet`).
 */
export async function tokenCommandSet(): Promise<boolean> {
  const access = (await readClaudeAccess()).access;
  return access?.source === "organization" || access?.source === "claude-settings";
}

/**
 * Which token a session uses, first match: a run's program or pool, then a
 * token command, then this account's file, then none (browser sign-in).
 * A program or pool that is set and answers nothing does not fall through.
 */
export async function accountSessionToken(input: {
  accountId: string;
  route: "program" | "pool" | "none";
  readRunToken: () => Promise<string | undefined>;
  commandSet: () => Promise<boolean>;
  fileToken: (accountId: string) => Promise<string | undefined>;
  /** Absent, the installed client is read. A test names the version it stands in for. */
  clientVersion?: () => Promise<string | undefined>;
  /** Absent, this computer's. A test names the one it stands in for. */
  platform?: NodeJS.Platform;
}): Promise<HandedToken | undefined> {
  const hand = async (token: string): Promise<HandedToken> => {
    const version = await (input.clientVersion ?? installedClientVersion)();
    if (!clientReadsTokenDescriptor(version, input.platform))
      throw new SetupTokenClientTooOld(input.platform);
    return { token };
  };
  if (input.route === "program" || input.route === "pool") {
    const run = await input.readRunToken();
    return run ? hand(run) : undefined;
  }
  if (await input.commandSet()) return undefined;
  const file = await input.fileToken(input.accountId);
  return file ? hand(file) : undefined;
}
