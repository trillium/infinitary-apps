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

/** A window run's answer carries at most this many characters of words. */
const MESSAGE_LIMIT = 400;

/**
 * The first mate's own door onto the screen moves (docs/screens.md, "The first
 * mate moves screens too"): the same window run a connected program's `show`
 * and `scroll` make, named by the first mate so a pin it holds says who holds
 * it. Moves answer to the person's switch; a place read changes nothing and
 * does not. Only the first mate's catalog lines reach the two moves
 * (`FIRSTMATE_MOVE_CHANNELS`, refused to every other asker by the dispatcher).
 */
export function screenMoveChannels(host: ScreenMoveHost) {
  const run = (screen: string, move: Extract<ScreenMove, { move: "show" | "scroll" }>) =>
    host.run(SCREEN_MOVE_COMMANDS[move.move], false, screen, encodeMove(move));

  return {
    "inf:screens:show": async (
      ...[screen, ask]: InvokeRequest<"inf:screens:show">
    ): Promise<WindowRunResult> => {
      if (!host.on()) throw new Error(MOVE_WORDS.off);
      if ((ask.card === undefined) === (ask.task === undefined))
        throw new Error(MOVE_WORDS.needsCardOrTask);
      const key = ask.task === undefined ? undefined : host.keyOf(ask.task);
      if (ask.task !== undefined && key === undefined)
        throw new Error(`No task ${ask.task}. Read its key from tasks.`);
      const { at, ...opened } = ask;
      const shown = await run(screen, {
        ...opened,
        by: FIRSTMATE_BY,
        ...(key !== undefined ? { task: key } : {}),
      });
      if (!shown.ran) throw new Error(shown.message);
      if (!at) return shown;
      // The point is a second move, so a heading that is not there leaves the show done and says so.
      const gone = await run(screen, {
        move: "scroll",
        by: FIRSTMATE_BY,
        to: at,
        ...(ask.instant ? { instant: true } : {}),
      });
      return gone.ran
        ? gone
        : { ...shown, message: `${shown.message}; ${gone.message}`.slice(0, MESSAGE_LIMIT) };
    },
    "inf:screens:scroll": async (
      ...[screen, ask]: InvokeRequest<"inf:screens:scroll">
    ): Promise<WindowRunResult> => {
      if (!host.on()) throw new Error(MOVE_WORDS.off);
      const gone = await run(screen, { ...ask, by: FIRSTMATE_BY });
      if (!gone.ran) throw new Error(gone.message);
      return gone;
    },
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
