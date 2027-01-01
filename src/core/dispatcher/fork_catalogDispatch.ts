import type { ActionActor } from "@shared/actions";
import { SCREEN_MOVE_LINES, screenMoveWords } from "@shared/fork_screenActions";
import { FIRSTMATE_MOVE_CHANNELS, MOVE_WORDS, type ScreenRow } from "@shared/fork_screenMoves";
import { wordsScreenName } from "@shared/wordsAuthority";
import { asTheCommand } from "../askedFromTheCommand";
import { onTheWords } from "../askedOnWords";
import type { CoreServices } from "../coreServices";

/**
 * The fork's parts of the catalog dispatch (`catalogDispatch.ts`), kept here
 * so that file carries a hook for each and none of their bodies.
 */

/** A raw request runs as the captain, and a program's lines are refused elsewhere: only the first mate's own lines move a screen under its name. */
export function refuseScreenMoveByOthers(actor: ActionActor, channel: string): void {
  if (actor.kind !== "firstmate" && FIRSTMATE_MOVE_CHANNELS.has(channel))
    throw new Error(MOVE_WORDS.firstMateOnly);
}

/**
 * Runs a handler, recording a press on the captain's typed words as theirs:
 * in the words' own origin, so the record names the program or command and
 * the connector gate meets the same ticks again.
 */
export function runOnTheWords<T>(
  asked: string,
  actor: ActionActor,
  services: CoreServices,
  run: () => T,
): T {
  if (asked !== "inf:cards:act" || actor.kind !== "firstmate" || !actor.words) return run();
  const screen = actor.words.screen;
  const inOrigin = () =>
    screen.kind === "connector"
      ? services.connector.as(screen.service, run)
      : screen.kind === "command"
        ? asTheCommand(run)
        : run();
  return onTheWords(
    {
      from: actor.words.from,
      ...(actor.words.askId ? { askId: actor.words.askId } : {}),
      screen: wordsScreenName(screen, actor.words.place),
    },
    actor.words.place,
    inOrigin,
  );
}

export const isScreenMoveLine = (name: string): boolean => SCREEN_MOVE_LINES.includes(name);

/** A screen move's feed line in the person's words: the card, the computer, the point. */
export function screenMoveTrail(
  name: string,
  args: readonly unknown[],
  before: unknown,
  result: unknown,
  services: CoreServices,
): { text: string } {
  return {
    text: screenMoveWords(
      name as "screen-show" | "screen-scroll",
      args,
      (before as ScreenRow[] | null) ?? [],
      (card) => services.supervisor.cards.get(card)?.title,
      ((result as { warnings?: string[] } | undefined)?.warnings?.length ?? 0) > 0,
    ),
  };
}
