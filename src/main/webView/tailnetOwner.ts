import { execFile } from "node:child_process";
import { join } from "node:path";
import { hostEnv } from "@core/hostEnv";
import { hostPlatform } from "@core/platform";
import { findOnPath, isExecutable } from "@core/userBin";

/**
 * Whether a tailnet device is one the captain signs in to Tailscale as: the
 * same Tailscale user as this Mac, and no tags (docs/web-view.md, "Who gets
 * in"). The web view lets such a device open its page with no key, except
 * this Mac itself, whose own tailnet addresses any program on it can reach.
 *
 * It asks Tailscale's own command line, through a child process with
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
 * The Tailscale command line this computer has: the program on the search
 * path first, then where the Mac app and Windows install theirs. Null when
 * none is installed, which refuses every device.
 */
export function tailscaleCli(
  env: NodeJS.ProcessEnv = hostEnv(),
  platform: NodeJS.Platform = hostPlatform(),
): string | null {
  const onPath = findOnPath(platform === "win32" ? "tailscale.exe" : "tailscale", env);
  if (onPath) return onPath;
  const installed =
    platform === "darwin"
      ? ["/Applications/Tailscale.app/Contents/MacOS/Tailscale"]
      : platform === "win32"
        ? [
            // i18n-exempt: the Windows install folder names, not words a person reads
            join(env.ProgramFiles ?? "C:\\Program Files", "Tailscale", "tailscale.exe"),
          ]
        : [];
  return installed.find((path) => isExecutable(path)) ?? null;
}

/**
 * Runs a Tailscale command with `hostEnv()` and the time limit, as a child
 * process. `TAILSCALE_BE_CLI=1` makes the Tailscale app's own program answer
 * as a command: without it, launched from the Dock or at login, it opens its
 * window and answers nothing.
 */
export const runTailscale: TailscaleRun = (cli, args) =>
  new Promise((resolve, reject) => {
    execFile(
      cli,
      args,
      {
        env: hostEnv({ TAILSCALE_BE_CLI: "1" }),
        timeout: OWNER_COMMAND_MS,
        maxBuffer: 4 * 1024 * 1024,
      },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
  });

// i18n-exempt: the field path in Tailscale's JSON answer, not words a person reads
const SELF_USER = ["Self", "UserID"];
// i18n-exempt: the field path in Tailscale's JSON answer, not words a person reads
const SELF_NODE = ["Self", "ID"];
// i18n-exempt: the field path in Tailscale's JSON answer, not words a person reads
const DEVICE_NODE = ["Node", "StableID"];
// i18n-exempt: the field path in Tailscale's JSON answer, not words a person reads
const DEVICE_USER = ["Node", "User"];
// i18n-exempt: the field path in Tailscale's JSON answer, not words a person reads
const DEVICE_TAGS = ["Node", "Tags"];

/**
 * Whether a device the Tailscale app names is the captain's own and untagged:
 * `whois` names its user and its tags, `status` names this Mac's user. A
 * tagged device, another user's, this Mac itself, or an answer that does not
 * name both users and both device ids is a no. This Mac is refused because a
 * program on it reaches its own tailnet address, and any program there could
 * otherwise act as the captain; `Self.ID` equal to `Node.StableID` names it
 * for both address families with no address text to compare. Pure, so the comparison is tested without a command.
 */
export function ownedAsYou(status: unknown, whois: unknown): boolean {
  const selfUser = readField(status, SELF_USER);
  const deviceUser = readField(whois, DEVICE_USER);
  if (typeof selfUser !== "number" || !Number.isFinite(selfUser)) return false;
  if (deviceUser !== selfUser) return false;
  const selfNode = readField(status, SELF_NODE);
  const deviceNode = readField(whois, DEVICE_NODE);
  if (typeof selfNode !== "string" || selfNode === "") return false;
  if (typeof deviceNode !== "string" || deviceNode === "" || deviceNode === selfNode) return false;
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
 * address. While one address is being asked, every other ask for it waits on
 * that same answer, so a flood of hellos starts one pair of commands, not one
 * pair each. A command that fails is a no and is not kept.
 */
export function ownerCheck(
  options: { cli?: () => string | null; run?: TailscaleRun; now?: () => number } = {},
): OwnerCheck {
  const cli = options.cli ?? (() => tailscaleCli());
  const run = options.run ?? runTailscale;
  const now = options.now ?? Date.now;
  const answers = new Map<string, { yes: boolean; at: number }>();
  const asking = new Map<string, Promise<boolean>>();

  async function ask(address: string, program: string): Promise<boolean> {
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
  }

  return (address) => {
    const known = answers.get(address);
    if (known && now() - known.at < OWNER_ANSWER_MS) return Promise.resolve(known.yes);
    const waiting = asking.get(address);
    if (waiting) return waiting;
    const program = cli();
    if (!program) return Promise.resolve(false);
    const answer = ask(address, program).finally(() => asking.delete(address));
    asking.set(address, answer);
    return answer;
  };
}

// i18n-exempt: the field paths in Tailscale's JSON answer, not words a person reads
const DEVICE_COMPUTED_NAME = ["Node", "ComputedName"];
// i18n-exempt: the field paths in Tailscale's JSON answer, not words a person reads
const DEVICE_DNS_NAME = ["Node", "Name"];

/**
 * The machine name `whois` gives a tailnet device: Tailscale's own computed
 * name, else the first label of its DNS name (`mini.tailnet.ts.net.`). Undefined
 * when the answer names neither, so the page's screen says no computer.
 */
export function machineNameOf(whois: unknown): string | undefined {
  const computed = readField(whois, DEVICE_COMPUTED_NAME);
  if (typeof computed === "string" && computed.trim() !== "") return computed.trim().slice(0, 128);
  const dns = readField(whois, DEVICE_DNS_NAME);
  const label = typeof dns === "string" ? dns.split(".")[0]?.trim() : undefined;
  return label ? label.slice(0, 128) : undefined;
}

/** Names the computer at a tailnet address, or undefined (`machineNamer`). */
export type MachineNamer = (address: string) => Promise<string | undefined>;

/**
 * The computer a web view page's address belongs to, for its screen: asked of
 * Tailscale's `whois` and kept for a minute per address. Loopback is the
 * computer serving the page, which the screens record names itself, so it is
 * never asked; a tailnet address with no command, a failing command or an
 * answer with no name is undefined, never a guess.
 */
export function machineNamer(
  options: {
    cli?: () => string | null;
    run?: TailscaleRun;
    now?: () => number;
    loopback?: (address: string) => boolean;
  } = {},
): MachineNamer {
  const cli = options.cli ?? (() => tailscaleCli());
  const run = options.run ?? runTailscale;
  const now = options.now ?? Date.now;
  const loopback = options.loopback ?? ((address) => LOOPBACK_ADDRESSES.has(address));
  const answers = new Map<string, { name: string | undefined; at: number }>();
  const asking = new Map<string, Promise<string | undefined>>();

  async function ask(address: string, program: string): Promise<string | undefined> {
    let name: string | undefined;
    try {
      name = machineNameOf(JSON.parse(await run(program, ["whois", "--json", address])));
    } catch {
      return undefined;
    }
    answers.set(address, { name, at: now() });
    return name;
  }

  return (address) => {
    if (loopback(address)) return Promise.resolve(undefined);
    const known = answers.get(address);
    if (known && now() - known.at < OWNER_ANSWER_MS) return Promise.resolve(known.name);
    const waiting = asking.get(address);
    if (waiting) return waiting;
    const program = cli();
    if (!program) return Promise.resolve(undefined);
    const answer = ask(address, program).finally(() => asking.delete(address));
    asking.set(address, answer);
    return answer;
  };
}

const LOOPBACK_ADDRESSES: ReadonlySet<string> = new Set(["127.0.0.1", "::1", "localhost"]);
