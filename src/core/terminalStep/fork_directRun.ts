import { execFile } from "node:child_process";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { DIRECT_WAIT_MS, outputTail, type TerminalStepResult } from "@shared/terminalStep";

/**
 * A run the person pressed from a window that is not at the computer
 * (docs/required-actions.md, "Run on a computer from any window") may come
 * back before it ends: at a prompt for a password, which no phone can type,
 * and after `DIRECT_WAIT_MS` still running. The wrapper's private folder
 * stays until the run ends, so a second order by run id hears the end.
 */
export type DirectOptions = { platform: NodeJS.Platform; directWaitMs?: number };

/** Whether a tty's settings read as a prompt that wants a hidden line: canonical input with echo off. */
export function wantsHiddenLine(sttyAll: string): boolean {
  return /(^|[\s;])icanon(?=[\s;]|$)/.test(sttyAll) && /(^|[\s;])-echo(?=[\s;]|$)/.test(sttyAll);
}

function stty(tty: string, platform: NodeJS.Platform): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      "/bin/stty",
      [platform === "darwin" ? "-f" : "-F", tty, "-a"],
      { timeout: 2_000 },
      (error, out) => resolve(error ? "" : out),
    );
  });
}

/** A run that answered waiting: its folder, held until the run ends or its wait does. */
const kept = new Map<string, string>();

/**
 * Keeps a waiting run's folder for the end order, and drops it once the
 * computer's own wait ends (`afterMs`): a home restart or a lost connection
 * never sends that order, and the folder holds the command's output.
 */
export function keepRun(runId: string, dir: string, afterMs: number): void {
  kept.set(runId, dir);
  setTimeout(() => {
    if (kept.get(runId) === dir) void dropKeptRun(runId);
  }, afterMs).unref();
}

export function keptRun(runId: string): string | undefined {
  return kept.get(runId);
}

export async function dropKeptRun(runId: string): Promise<void> {
  const dir = kept.get(runId);
  kept.delete(runId);
  if (dir) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
}

/**
 * The check a direct run makes on each poll of its folder: waiting at a
 * password prompt (seen twice in a row, so a program that flips echo for an
 * instant does not count) or past the wait, with the output so far.
 */
export function directWatch(
  options: DirectOptions,
): (dir: string) => Promise<TerminalStepResult | undefined> {
  const started = Date.now();
  let hidden = 0;
  return async (dir) => {
    const output = async () =>
      outputTail(await readFile(join(dir, "output"), "utf8").catch(() => ""));
    const tty = (await readFile(join(dir, "tty"), "utf8").catch(() => "")).trim();
    const running = await readFile(join(dir, "running"), "utf8").then(
      () => true,
      () => false,
    );
    if (running && tty.startsWith("/dev/")) {
      hidden = wantsHiddenLine(await stty(tty, options.platform)) ? hidden + 1 : 0;
      if (hidden >= 2) return { status: "waiting", why: "password", output: await output() };
    }
    if (Date.now() - started >= (options.directWaitMs ?? DIRECT_WAIT_MS))
      return { status: "waiting", why: "long", output: await output() };
    return undefined;
  };
}
