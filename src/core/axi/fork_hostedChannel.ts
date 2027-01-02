import type { CountedTime } from "./fork_countedTime";
import type { AxiCallMessage, OpAnswer } from "./protocol";

/**
 * What a crew host's command channel has that no other does
 * (docs/helper/fork_crew-host.md).
 */

/** One command as the relay passes it on. */
export type RelayedCommand = { tool: string; cwd: string };

/** How a crew host's channel reaches the app's, which keeps the load line, feedback and sharing. */
export type ChannelRelay = {
  serves(tool: string): boolean;
  /** Undefined for an operation this channel answers itself. */
  ask(
    taskId: string,
    command: RelayedCommand,
    message: AxiCallMessage,
    signal?: AbortSignal,
  ): Promise<OpAnswer> | undefined;
};

export type HostedChannel = {
  /** How a command's bound counts time; in a crew host it stands still while no app is there. */
  counted?: CountedTime;
  /** The commands whose operations the app answers on its own channel (`AxiChannel.relayed`). */
  relay?: ChannelRelay;
};

export const COMMANDS_CLOSED: OpAnswer = {
  // i18n-exempt: a command's own answer, which the crewmate reads
  text: "This task's commands are closed.",
  refused: "refused",
};

/** `work`, or `late` once `signal` aborts if that comes first. */
export async function unlessOver<T, L>(
  signal: AbortSignal,
  work: Promise<T>,
  late: L,
): Promise<T | L> {
  let end = () => {};
  const over = new Promise<L>((resolve) => {
    end = () => resolve(late);
    signal.addEventListener("abort", end, { once: true });
    if (signal.aborted) end();
  });
  try {
    return await Promise.race([work, over]);
  } finally {
    signal.removeEventListener("abort", end);
  }
}
