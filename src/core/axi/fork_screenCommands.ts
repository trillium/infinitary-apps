import {
  type At,
  encodeMove,
  MOVE_WORDS,
  type PlaceAnswer,
  placeAnswerSchema,
  SCREEN_MOVE_COMMANDS,
  type ScreenMove,
} from "@shared/fork_screenMoves";
import { type CardView, viewAsked } from "@shared/fork_screenView";
import type { WindowRunResult } from "@shared/windowRun";
import { AxiError } from "axi-sdk-js";
import type { CaptainConnection } from "./captainCommands";
import type { AxiArguments } from "./cli";
import type { CaptainHelpers } from "./windowProgramCommands";

/**
 * `infinitary-axi screen`, the captain's terminal on the screen moves
 * (docs/screens.md, "Moving what a screen shows"): list the screens with what
 * each shows and how far down, show a card or a task's record, read the place
 * and scroll to a point. The terminal is its own mover, named `terminal`; the
 * Settings switch for connected programs does not govern it.
 */

/** Who the terminal is to a pin: a program's name stands in the same place. */
const TERMINAL = "terminal";

// i18n-exempt: a terminal command's usage, never shown in the window
export const SCREEN_USAGE =
  "screen [list | show <screen> (--card <id> | --task <key> [--tab <tab>]) [--pin | --unpin] [--at <point>] [--maximize | --restore] [--picture <number> | --close-picture] | place <screen> [--headings] | scroll <screen> <point>] [--instant] [--json]";

/** A point as a terminal writes it: top, end, #anchor, a fraction from 0 to 1, or a heading's words. */
export function pointFrom(word: string, headingFlag: string | undefined): At {
  if (headingFlag !== undefined) return { heading: headingFlag };
  const trimmed = word.trim();
  if (trimmed === "top" || trimmed === "end") return { edge: trimmed };
  if (trimmed.startsWith("#") && trimmed.length > 1) return { anchor: trimmed.slice(1) };
  const number = Number(trimmed);
  if (trimmed !== "" && Number.isFinite(number) && number >= 0 && number <= 1)
    return { fraction: number };
  return { heading: trimmed };
}

type Row = {
  screen: string;
  on: string;
  kind: string;
  card: string | null;
  record?: { task: string; tab: string };
  place?: { top: number; bottom: number; at_end: boolean; heading?: string };
  pinned?: { by: string };
  view?: CardView | null;
  visible: boolean;
};

/** What a screen opened over its card, as one word and number of a row. */
function openWords(view: CardView | null | undefined): string {
  if (!view?.open) return "";
  return view.open.number === undefined
    ? view.open.kind
    : `${view.open.kind} ${view.open.number}/${view.open.of ?? "?"}`;
}

export function screenCommands({ invalid, read, listed, printed }: CaptainHelpers) {
  async function run(
    connection: CaptainConnection,
    screen: string,
    move: ScreenMove,
  ): Promise<{ message: string; value?: PlaceAnswer }> {
    const command = SCREEN_MOVE_COMMANDS[move.move];
    const result = await read<WindowRunResult>(connection, "screen", "inf:window:run", [
      command,
      false,
      screen,
      encodeMove(move),
    ]);
    if (!result.ran) {
      if (result.why === "unknown") invalid(result.message);
      throw new AxiError(result.message, "REFUSED");
    }
    const value = placeAnswerSchema.safeParse(result.value);
    return { message: result.message, ...(value.success ? { value: value.data } : {}) };
  }

  const answer = (screen: string, done: { message: string; value?: PlaceAnswer }) => ({
    screen,
    result: done.message,
    ...(done.value?.front ? { front: done.value.front } : {}),
    ...(done.value?.place ? { place: done.value.place } : {}),
    ...(done.value?.pinned ? { pinned: done.value.pinned.by } : {}),
    ...(done.value?.view ? { view: done.value.view } : {}),
    ...(done.value?.headings ? { headings: done.value.headings } : {}),
  });

  // i18n-exempt: a terminal command's answers, never shown in the window
  return async function screenCommand(
    args: AxiArguments,
    connection: CaptainConnection,
  ): Promise<string> {
    const verb = args.positional[0] ?? "list";
    if (!["list", "show", "place", "scroll"].includes(verb))
      // i18n-exempt: a terminal command's answer, never shown in the window
      invalid(`Unknown verb ${verb} for screen`, ["Verbs: list, show, place, scroll"]);
    if (verb === "list") {
      // i18n-exempt: a terminal command's answer, never shown in the window
      if (args.positional.length > 1) invalid("screen list takes no words");
      const rows = await read<Row[]>(connection, "screen", "inf:screens:list", []);
      return printed(
        args,
        listed(
          "screens",
          rows.map((one) => ({
            screen: one.screen,
            on: one.on,
            kind: one.kind,
            shows: one.card ?? (one.record ? `${one.record.task} ${one.record.tab}` : ""),
            top: one.place?.top ?? "",
            bottom: one.place?.bottom ?? "",
            at_end: one.place ? one.place.at_end : "",
            heading: one.place?.heading ?? "",
            pinned: one.pinned?.by ?? "",
            maximized: one.view ? one.view.maximized : "",
            open: openWords(one.view),
            visible: one.visible,
          })),
          [
            "screen",
            "on",
            "kind",
            "shows",
            "top",
            "bottom",
            "at_end",
            "heading",
            "pinned",
            "maximized",
            "open",
            "visible",
          ],
          args,
          "0 screens",
          { whole: true },
        ),
        // i18n-exempt: a terminal command's answer, never shown in the window
        ["Move one with: infinitary-axi screen show <screen> --card <id>"],
      );
    }
    const screen = args.positional[1];
    // i18n-exempt: a terminal command's answer, never shown in the window
    if (!screen) return invalid("This takes a screen", [`Usage: infinitary-axi ${SCREEN_USAGE}`]);
    const flag = (name: string) => {
      const value = args.flags[name];
      return typeof value === "string" ? value : undefined;
    };
    const instant = args.flags["--instant"] === true;
    if (verb === "place") {
      // i18n-exempt: a terminal command's answer, never shown in the window
      if (args.positional.length > 2) invalid("screen place takes one screen");
      const done = await run(connection, screen, {
        move: "place",
        ...(args.flags["--headings"] === true ? { headings: true } : {}),
      });
      return printed(args, answer(screen, done), []);
    }
    if (verb === "scroll") {
      // i18n-exempt: a terminal command's answer, never shown in the window
      if (args.positional.length > 3) invalid("screen scroll takes one screen and one point");
      const word = args.positional[2];
      if (word === undefined && flag("--heading") === undefined)
        // i18n-exempt: a terminal command's answer, never shown in the window
        invalid(MOVE_WORDS.oneOf, [`Usage: infinitary-axi ${SCREEN_USAGE}`]);
      const done = await run(connection, screen, {
        move: "scroll",
        by: TERMINAL,
        to: pointFrom(word ?? "", flag("--heading")),
        ...(instant ? { instant: true } : {}),
      });
      return printed(args, answer(screen, done), []);
    }
    // i18n-exempt: a terminal command's answer, never shown in the window
    if (args.positional.length > 2) invalid("screen show takes one screen");
    const card = flag("--card");
    const task = flag("--task");
    if ((card === undefined) === (task === undefined)) invalid(MOVE_WORDS.needsCardOrTask);
    if (args.flags["--pin"] === true && args.flags["--unpin"] === true)
      // i18n-exempt: a terminal command's answer, never shown in the window
      invalid("--pin and --unpin cannot both be given");
    if (args.flags["--maximize"] === true && args.flags["--restore"] === true)
      // i18n-exempt: a terminal command's answer, never shown in the window
      invalid("--maximize and --restore cannot both be given");
    const picture = flag("--picture");
    if (picture !== undefined && args.flags["--close-picture"] === true)
      // i18n-exempt: a terminal command's answer, never shown in the window
      invalid("--picture and --close-picture cannot both be given");
    if (picture !== undefined && !/^[1-9]\d{0,3}$/.test(picture))
      // i18n-exempt: a terminal command's answer, never shown in the window
      invalid("--picture takes a picture's number, counted from 1");
    const view = viewAsked({
      ...(args.flags["--maximize"] === true ? { maximized: true } : {}),
      ...(args.flags["--restore"] === true ? { maximized: false } : {}),
      ...(picture !== undefined ? { picture: Number(picture) } : {}),
      ...(args.flags["--close-picture"] === true ? { picture: null } : {}),
    });
    if (view && card === undefined) invalid(MOVE_WORDS.viewNeedsCard);
    const at = flag("--at");
    const done = await run(connection, screen, {
      move: "show",
      by: TERMINAL,
      ...(card !== undefined ? { card } : {}),
      ...(task !== undefined ? { task } : {}),
      ...(flag("--tab") !== undefined ? { tab: flag("--tab") as string } : {}),
      ...(args.flags["--pin"] === true ? { pin: true } : {}),
      ...(args.flags["--unpin"] === true ? { pin: false } : {}),
      ...(at !== undefined ? { at: pointFrom(at, undefined) } : {}),
      ...(instant ? { instant: true } : {}),
      ...view,
    });
    return printed(args, answer(screen, done), []);
  };
}
