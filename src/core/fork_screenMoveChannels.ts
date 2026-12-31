import {
  encodeMove,
  FIRSTMATE_BY,
  MOVE_WORDS,
  SCREEN_MOVE_COMMANDS,
  type ScreenMove,
} from "@shared/fork_screenMoves";
import type { InvokeRequest } from "@shared/ipc";
import type { WindowRunResult } from "@shared/windowRun";

/** What the first mate's screen moves need of the home. */
export type ScreenMoveHost = {
  /** The one window run every screen move takes, whichever process serves the screen. */
  run: (command: string, front: boolean, on: string, target: string) => Promise<WindowRunResult>;
  /** Whether the person's switch lets programs move what screens show. */
  on: () => boolean;
  /** A task's key from its id or key, or undefined when no task has either. */
  keyOf: (task: string) => string | undefined;
};

/**
 * The first mate's own door onto the screen moves (docs/screens.md, "The first
 * mate moves screens too"): the same window run a connected program's `show`
 * and `scroll` make, named by the first mate so a pin it holds says who holds
 * it. Moves answer to the person's switch; a place read changes nothing and
 * does not.
 */
export function screenMoveChannels(host: ScreenMoveHost) {
  async function make(screen: string, move: ScreenMove): Promise<WindowRunResult> {
    if (!host.on()) throw new Error(MOVE_WORDS.off);
    const result = await host.run(
      SCREEN_MOVE_COMMANDS[move.move as "show" | "scroll"],
      false,
      screen,
      encodeMove(move),
    );
    if (!result.ran) throw new Error(result.message);
    return result;
  }

  return {
    "inf:screens:show": async (...[screen, ask]: InvokeRequest<"inf:screens:show">) => {
      if (!host.on()) throw new Error(MOVE_WORDS.off);
      if ((ask.card === undefined) === (ask.task === undefined))
        throw new Error(MOVE_WORDS.needsCardOrTask);
      const key = ask.task === undefined ? undefined : host.keyOf(ask.task);
      if (ask.task !== undefined && key === undefined)
        throw new Error(`No task ${ask.task}. Read its key from tasks.`);
      return make(screen, {
        ...ask,
        by: FIRSTMATE_BY,
        ...(key !== undefined ? { task: key } : {}),
      });
    },
    "inf:screens:scroll": async (...[screen, ask]: InvokeRequest<"inf:screens:scroll">) =>
      make(screen, { ...ask, by: FIRSTMATE_BY }),
    "inf:screens:place": async (
      ...[screen, headings]: InvokeRequest<"inf:screens:place">
    ): Promise<WindowRunResult> =>
      host.run(
        SCREEN_MOVE_COMMANDS.place,
        false,
        screen,
        encodeMove({ move: "place", ...(headings ? { headings: true } : {}) }),
      ),
  };
}
