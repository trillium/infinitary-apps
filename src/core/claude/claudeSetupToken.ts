import { createHash } from "node:crypto";
import type { CutOff } from "@shared/authFailure";
import { type HostProgram, runHostProgram } from "../hostProgram";

/**
 * A Claude setup token: the long-lived token `claude setup-token` prints for
 * a Claude subscription, which a run hands to the client as
 * `CLAUDE_CODE_OAUTH_TOKEN` in place of an interactive sign-in
 * (docs/claude-client.md, "A Claude setup token").
 *
 * Where it comes from is the person's own program, named in the run's
 * settings file (`claudeSetupTokenCommand`, an argument list that runs
 * without a shell): the token never sits in a file of ours, in the
 * environment of the app or in a log. This module runs that program, keeps
 * its answer for a moment, and hands the value only to the code that starts
 * a client. Everything else sees a digest (`setupTokenDigest`).
 *
 * `claudeEnvFor` removes `CLAUDE_CODE_OAUTH_TOKEN` from every client's
 * environment on purpose: an ambient token would silently serve a login the
 * person never connected here. This is the one sanctioned way back in, and
 * it is per client: the session that asked for it gets it, nothing else.
 */

/** The program that prints the token: an executable's full path, then its arguments. */
export type SetupTokenCommand = HostProgram;

/** How long a program may take to answer; a hung keychain prompt must not hang a launch. */
export const SETUP_TOKEN_TIMEOUT_MS = 10_000;

/** A token is never read again sooner than this: health is asked for often, a program is not free. */
export const SETUP_TOKEN_CACHE_MS = 30_000;

/** The most a program may print; a token is a few hundred characters. */
const MAX_OUTPUT_BYTES = 8 * 1024;

/** One token: no whitespace, long enough to be one. What the client does with it is its own business. */
const TOKEN_SHAPE = /^[A-Za-z0-9._~+/=-]{20,2048}$/;

/** Runs the program and returns what it printed; a stand-in for tests. */
export type RunSetupTokenCommand = (command: SetupTokenCommand) => Promise<string>;

const runCommand: RunSetupTokenCommand = (command) =>
  runHostProgram(command, { timeoutMs: SETUP_TOKEN_TIMEOUT_MS, maxBytes: MAX_OUTPUT_BYTES });

/** The value of one printout, or undefined when it is not one token. */
export function parseSetupToken(printed: string): string | undefined {
  const token = printed.trim();
  return TOKEN_SHAPE.test(token) ? token : undefined;
}

/** A token's stand-in everywhere but the launch: equal tokens, equal digests, nothing of the value. */
export function setupTokenDigest(token: string): string {
  return createHash("sha256").update(`setup-token\0${token}`).digest("hex").slice(0, 16);
}

/** The text with every occurrence of the token taken out, for a line that may go to a log. */
export function redactSetupToken(text: string, token: string | undefined): string {
  // i18n-exempt: a marker left in a log line, read by a developer, never shown in the app.
  return token ? text.split(token).join("[setup token]") : text;
}

type Cached = { command: string; at: number; token: string | undefined };

let configured: SetupTokenCommand | undefined;
let cache: Cached | undefined;
let pending: { command: string; read: Promise<string | undefined> } | undefined;

/**
 * The program a run's settings file names (`claudeSetupTokenCommand`), set
 * before anything asks for a token. No program, no setup token: the account
 * reads its sign-in as before.
 */
export function configureClaudeSetupToken(command: SetupTokenCommand | undefined): void {
  configured = command && command.length > 0 ? [...command] : undefined;
  cache = undefined;
  pending = undefined;
}

/**
 * Several tokens in place of the one program (`claudeTokenPool.ts` registers
 * itself here, so this module never imports it): the pool answers which token
 * a launch uses, and a run names the program or the pool, never both.
 */
export type SetupTokenPool = {
  read(): Promise<string | undefined>;
  /** A turn on this token was refused as spent; true when another token can take the next turn. */
  refuse(token: string, cutOff: CutOff): boolean;
  /** Whether a spent reading on this token would leave another token to run on, before the refusal is told. */
  canStepPast?(token: string): boolean;
  /** The earliest reset among the other tokens when each of them is held, else undefined. */
  earliestOtherReset?(token: string): number | undefined;
  /** When every token is held, the earliest reset among them: the account's own hold ends there. */
  earliestReset?(): number | undefined;
  /** Names the tokens the pool holds, not the one a turn runs on: an edit changes it, a rotation does not. */
  login: string;
};

/**
 * A turn that ran on `token` was refused as spent until a reset. True when the
 * pool holds that token alone and has another to run on, so the caller records
 * no cut-off against the whole account; false when there is no pool, the token
 * is not one of its own, or nothing else is left.
 */
export function settleSetupTokenCutOff(token: string, cutOff: CutOff): boolean {
  return pool?.refuse(token, cutOff) ?? false;
}

/** Whether the pool can run on another token once this one is spent. */
export function setupTokenCanStepPast(token: string): boolean {
  return pool?.canStepPast?.(token) ?? false;
}

/** The earliest reset among the pool's other tokens when each is held, else undefined. */
export function setupTokenEarliestOtherReset(token: string): number | undefined {
  return pool?.earliestOtherReset?.(token);
}

/** The earliest reset among the pool's tokens when all are held, else undefined. */
export function setupTokenEarliestReset(): number | undefined {
  return pool?.earliestReset?.();
}

let pool: SetupTokenPool | undefined;
/**
 * The tokens a person already keeps in a folder on this Mac
 * (`claudeTokenFolder.ts`): read when nothing above names a token, and before
 * any token their shell sets, so the account never depends on a shell that
 * did not answer.
 */
let folder: Pick<SetupTokenPool, "read"> | undefined;

export function registerFolderSetupTokens(next: Pick<SetupTokenPool, "read"> | undefined): void {
  folder = next;
}

/** The token one program prints now, read the way a run's configured program is. */
export async function readSetupTokenFrom(
  command: SetupTokenCommand,
  run: RunSetupTokenCommand = runCommand,
): Promise<string | undefined> {
  return run(command).then(
    (printed) => parseSetupToken(printed),
    () => undefined,
  );
}

/**
 * The login a token signs the account in as, for the stamp a refusal is
 * recorded under. A pool is one login however its turns rotate between
 * tokens: a stamp that followed the token would read each step as a new
 * sign-in, which ends the account's cut-off and model holds. Adding, removing
 * or replacing a token changes the stamp, so a held account gets its turn again.
 */
export function setupTokenLogin(token: string): string {
  return setupTokenDigest(pool ? `\0${pool.login}` : token);
}

export function registerSetupTokenPool(next: SetupTokenPool | undefined): void {
  pool = next;
}

/**
 * Which route the next token read takes, in the order `readSetupToken` tries
 * them: a run's program, a run's pool, the folder, or none registered.
 */
export function setupTokenRoute(): "program" | "pool" | "folder" | "none" {
  if (pool) return "pool";
  if (configured) return "program";
  return folder ? "folder" : "none";
}

/** Whether a run's settings or the app's saved pool named a program or a pool, which is when the account shows a setup token. */
export function setupTokenConfigured(): boolean {
  return configured !== undefined || pool !== undefined;
}

export type ReadSetupTokenOptions = {
  run?: RunSetupTokenCommand;
  now?: () => number;
};

/**
 * The token the configured program prints now, or undefined when none is
 * configured, the program fails or it prints something that is not one
 * token. A failure reads as no token: the account then reads its
 * subscription sign-in, and nothing says why in a log that could hold more.
 */
export async function readSetupToken(
  options: ReadSetupTokenOptions = {},
): Promise<string | undefined> {
  if (pool) return pool.read();
  const command = configured;
  if (!command) return folder?.read();
  const key = JSON.stringify(command);
  const now = (options.now ?? Date.now)();
  if (cache && cache.command === key && now - cache.at < SETUP_TOKEN_CACHE_MS) return cache.token;
  if (pending && pending.command === key) return pending.read;
  const read = (options.run ?? runCommand)(command).then(
    (printed) => parseSetupToken(printed),
    () => undefined,
  );
  pending = { command: key, read };
  const token = await read;
  if (pending?.read === read) {
    pending = undefined;
    if (configured && JSON.stringify(configured) === key) cache = { command: key, at: now, token };
  }
  return token;
}
