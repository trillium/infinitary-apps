import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { hostEnv } from "@core/hostEnv";

/**
 * Whether a tailnet device is one the captain signs in to Tailscale as: the
 * same Tailscale user as this Mac, and no tags (docs/web-view.md, "Who gets
 * in"). The web view lets such a device open its page with no key.
 *
 * It asks the Tailscale app's own command line, through a child process with
 * `hostEnv()`. Every doubt refuses: no command, a command that fails or runs
 * past the time limit, an answer that does not read, or a device it does not
 * name.
 */

/** The longest one command may take; the socket's own hello limit is longer. */
export const OWNER_COMMAND_MS = 2000;
/** How long a yes or a no stands for one address before it is asked again. */
export const OWNER_ANSWER_MS = 60_000;

/** Runs one Tailscale command and returns its standard output; rejects on any failure. */
export type TailscaleRun = (cli: string, args: string[]) => Promise<string>;

/** Whether the device at a tailnet address is the captain's own and untagged. */
export type OwnerCheck = (address: string) => Promise<boolean>;

/**
 * The places the Tailscale command line lives on macOS: the Tailscale app's
 * own program first, then a Homebrew or a standard install.
 */
const CLI_PATHS = [
  "/Applications/Tailscale.app/Contents/MacOS/Tailscale",
  "/opt/homebrew/bin/tailscale",
  "/usr/local/bin/tailscale",
];

/** The first Tailscale command line on this Mac, or null when none is installed. */
export function tailscaleCli(exists: (path: string) => boolean = existsSync): string | null {
  return CLI_PATHS.find((path) => exists(path)) ?? null;
}

/** Runs a Tailscale command with `hostEnv()` and the time limit, as a child process. */
export const runTailscale: TailscaleRun = (cli, args) =>
  new Promise((resolve, reject) => {
    execFile(
      cli,
      args,
      { env: hostEnv(), timeout: OWNER_COMMAND_MS, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
  });

// i18n-exempt: the field path in Tailscale's JSON answer, not words a person reads
const SELF_USER = ["Self", "UserID"];
// i18n-exempt: the field path in Tailscale's JSON answer, not words a person reads
const DEVICE_USER = ["Node", "User"];
// i18n-exempt: the field path in Tailscale's JSON answer, not words a person reads
const DEVICE_TAGS = ["Node", "Tags"];

/**
 * Whether a device the Tailscale app names is the captain's own and untagged:
 * `whois` names its user and its tags, `status` names this Mac's user. A
 * tagged device, another user's, or an answer that does not name both users
 * is a no. Pure, so the comparison is tested without a command.
 */
export function ownedAsYou(status: unknown, whois: unknown): boolean {
  const selfUser = readField(status, SELF_USER);
  const deviceUser = readField(whois, DEVICE_USER);
  if (typeof selfUser !== "number" || !Number.isFinite(selfUser)) return false;
  if (deviceUser !== selfUser) return false;
  const tags = readField(whois, DEVICE_TAGS);
  // A device with no tags leaves the field out; a tagged one names them.
  return tags === undefined || (Array.isArray(tags) && tags.length === 0);
}

function readField(value: unknown, path: string[]): unknown {
  let at: unknown = value;
  for (const key of path) {
    if (typeof at !== "object" || at === null || !(key in at)) return undefined;
    at = (at as Record<string, unknown>)[key];
  }
  return at;
}

/**
 * The check the web view asks for a keyless device, with the Settings switch in
 * front: switched off, nothing is asked and every such device is refused. The
 * switch is read at each ask, so turning it off reaches a running page at once.
 */
export function keylessPeerFor(keyless: () => boolean, check: OwnerCheck): OwnerCheck {
  return async (address) => (keyless() ? check(address) : false);
}

/**
 * The owner check for this Mac. A definitive answer stands for a minute per
 * address; a command that fails is a no and is asked again at once, so a
 * slow command never stands for a minute.
 */
export function ownerCheck(
  options: { cli?: () => string | null; run?: TailscaleRun; now?: () => number } = {},
): OwnerCheck {
  const cli = options.cli ?? (() => tailscaleCli());
  const run = options.run ?? runTailscale;
  const now = options.now ?? Date.now;
  const answers = new Map<string, { yes: boolean; at: number }>();
  return async (address) => {
    const known = answers.get(address);
    if (known && now() - known.at < OWNER_ANSWER_MS) return known.yes;
    const program = cli();
    if (!program) return false;
    let yes: boolean;
    try {
      const status: unknown = JSON.parse(await run(program, ["status", "--json"]));
      const whois: unknown = JSON.parse(await run(program, ["whois", "--json", address]));
      yes = ownedAsYou(status, whois);
    } catch {
      return false;
    }
    answers.set(address, { yes, at: now() });
    return yes;
  };
}
