import { z } from "zod";
import type { ActionLine } from "./actionLine";
import {
  type At,
  type FirstmateScroll,
  type FirstmateShow,
  MOVE_WORDS,
  type PlaceAnswer,
  type PointAsked,
  placeAnswerSchema,
  pointArguments,
  pointOf,
  type ScreenRow,
} from "./fork_screenMoves";

const screenName = z.string().trim().min(1).max(80);

/** What the first mate reads of the screens: each one's id, where it is and what it shows and how far down. */
export function screensRead(rows: readonly ScreenRow[]): Record<string, unknown> {
  return {
    screens: rows.map((row) => ({
      screen: row.screen,
      on: row.on,
      kind: row.kind,
      ...(row.card ? { card: row.card } : {}),
      ...(row.record ? { record: `${row.record.task} ${row.record.tab}` } : {}),
      ...(row.place ? { place: row.place } : {}),
      ...(row.pinned ? { pinned_by: row.pinned.by } : {}),
      visible: row.visible,
    })),
  };
}

/** The answer of a move: the words the screen gave, and where it is now, which the first mate says in its reply. */
function answerOf(result: unknown): Record<string, unknown> | undefined {
  const { message, value, warnings } = (result ?? {}) as {
    message?: string;
    value?: unknown;
    warnings?: string[];
  };
  const parsed = placeAnswerSchema.safeParse(value);
  const { front, place, pinned }: Partial<PlaceAnswer> = parsed.success ? parsed.data : {};
  return {
    ...(message ? { message } : {}),
    ...(warnings?.length ? { warnings } : {}),
    ...(front ? { front } : {}),
    ...(place ? { place } : {}),
    ...(pinned ? { pinned_by: pinned.by } : {}),
  };
}

/** A point in the words a person reads in Activity. */
function pointWords(at: At): string {
  // i18n-exempt: a catalog action's Activity line without doneSaid stays English (docs/i18n.md, "Saved facts")
  const words = {
    fraction: "fraction" in at ? `${Math.round(at.fraction * 100)}% down` : "",
    heading: "heading" in at ? `the heading "${at.heading}"` : "",
    anchor: "anchor" in at ? `#${at.anchor}` : "",
    edge: "edge" in at ? (at.edge === "top" ? "the top" : "the end") : "",
  };
  return Object.values(words).find((one) => one !== "") ?? "";
}

/**
 * The words of a move's Activity line, in the person's terms: the card by its
 * title or the task by its key, the screen by its computer and kind, and the
 * point in words, never an id or the request's JSON (the same as `show-card`
 * and `show-task`). `rows` are the screens as they were before the move.
 */
export function screenMoveWords(
  name: "screen-show" | "screen-scroll",
  args: readonly unknown[],
  rows: readonly ScreenRow[],
  cardTitle: (card: string) => string | undefined,
  /** The show's point was not there, so the line does not say it was reached. */
  missed = false,
): string {
  const [screen, move] = args as [string, FirstmateShow | FirstmateScroll];
  const row = rows.find((one) => one.screen === screen);
  // i18n-exempt: a catalog action's Activity line without doneSaid stays English (docs/i18n.md, "Saved facts")
  const where = row
    ? `${row.on} ${row.kind === "browser" ? "web page" : row.kind}`
    : screen === "browser"
      ? "the web page used last"
      : screen === "here"
        ? "the window on the first mate's computer"
        : "a screen";
  const titled = (card: string) => `"${cardTitle(card) ?? "a card"}"`; // i18n-exempt: Activity words, as above
  if (name === "screen-show") {
    const shown = move as FirstmateShow;
    // i18n-exempt: Activity words, as above
    const what = shown.card
      ? titled(shown.card)
      : `${shown.task}'s record${shown.tab ? `, ${shown.tab} tab` : ""}`;
    // i18n-exempt: Activity words, as above
    return `showed ${what} on ${where}${shown.pin ? " and held it in front" : ""}${shown.at && !missed ? `, at ${pointWords(shown.at)}` : ""}`;
  }
  // i18n-exempt: Activity words, as above
  const front = row?.card
    ? titled(row.card)
    : row?.record
      ? `${row.record.task}'s record`
      : undefined;
  // i18n-exempt: Activity words, as above
  return `scrolled ${front ? `${front} on ` : ""}${where} to ${pointWords((move as FirstmateScroll).to)}`;
}

/** The lines whose Activity words `screenMoveWords` writes. */
export const SCREEN_MOVE_LINES: readonly string[] = ["screen-show", "screen-scroll"];

/**
 * The first mate's screen moves (docs/screens.md, "The first mate moves
 * screens too"): the same two moves a connected program's `show` and `scroll`
 * make, made as the first mate, under the same switch, Let programs move what
 * your screens show. The first mate lists the screens with `app_state` on
 * either line and reads a place with the `screen-place` read.
 */
export const screenActionLines = {
  "screen-show": {
    area: "general",
    tier: "asked",
    change: "inf:screens:show",
    current: "inf:screens:list",
    // A move writes no setting, so it never waits behind the captain's Settings clicks, which a screen that does not answer would hold for 30 seconds.
    unqueued: true,
    value: z.strictObject({
      screen: screenName,
      card: z.string().trim().min(1).max(256).optional(),
      task: z.string().trim().min(1).max(64).optional(),
      tab: z.string().trim().min(1).max(64).optional(),
      pin: z.boolean().optional(),
      at: z.strictObject(pointArguments).optional(),
      instant: z.boolean().optional(),
    }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Open a card or a task's record on one of the captain's screens when they ask to see it or to be shown a part of it. current lists the screens, each a window or web view page, with its id, its computer, what it shows and how far down. screen is one id from current, or browser (the web view's page used last); here is the window on the first mate's own computer, which is not always the one the captain is at, so for 'on the MacBook' pick the id whose computer is the MacBook. Phones are listed but no move reaches them. card is an open card's id, or task is a key with an optional tab (info, timeline, cards, files, activity, crewmate or browser). pin true holds it in front against cards that hold their place and a program's show until the captain presses a key, clicks or taps on that screen; at goes to a point once it shows, as screen-scroll does, and a point that is not there leaves the show done and says so. Say in your reply which screen you moved and where. It changes nothing else and needs the captain's switch Let programs move what your screens show; show-card and show-task open on the window the captain is at.",
    alwaysTrail: true,
    toRequest: (v) => {
      if ((v.card === undefined) === (v.task === undefined))
        throw new Error(MOVE_WORDS.needsCardOrTask);
      const at = v.at ? pointOf(v.at as PointAsked) : undefined;
      if (v.at && !at) throw new Error(MOVE_WORDS.oneOf);
      const move: FirstmateShow = {
        move: "show",
        ...(v.card !== undefined ? { card: v.card as string } : {}),
        ...(v.task !== undefined ? { task: v.task as string } : {}),
        ...(v.tab !== undefined ? { tab: v.tab as string } : {}),
        ...(v.pin !== undefined ? { pin: v.pin as boolean } : {}),
        ...(at ? { at } : {}),
        ...(v.instant ? { instant: true } : {}),
      };
      return [v.screen, move];
    },
    readValue: (current) => screensRead(current as ScreenRow[]),
    // The move's own answer carries where the screen is now; the list read beside it would hold the old place for 300 ms.
    changedValue: () => ({}),
    answers: answerOf,
    // i18n-exempt: a catalog action's Activity line without doneSaid stays English (docs/i18n.md, "Saved facts")
    done: (v) => String(v.text),
  },
  "screen-scroll": {
    area: "general",
    tier: "asked",
    change: "inf:screens:scroll",
    current: "inf:screens:list",
    unqueued: true,
    value: z.strictObject({
      screen: screenName,
      ...pointArguments,
      instant: z.boolean().optional(),
    }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Scroll the card or record in front on one of the captain's screens to a point, smoothly, when they ask to be pointed at a part of it: screen as screen-show names it, and exactly one of fraction (0 top to 1 end), heading (its words, in any case; screen-place lists them), anchor (an element's id) or edge (top or end). It opens closed sections above the point, leaves space above it and marks it briefly; instant cuts the scroll, and the captain's wheel or a key stops it. The answer says where it stopped. Say in your reply what you scrolled to. Needs the captain's switch Let programs move what your screens show.",
    alwaysTrail: true,
    toRequest: (v) => {
      const to = pointOf(v as PointAsked);
      if (!to) throw new Error(MOVE_WORDS.oneOf);
      const move: FirstmateScroll = {
        move: "scroll",
        to,
        ...(v.instant ? { instant: true } : {}),
      };
      return [v.screen, move];
    },
    readValue: (current) => screensRead(current as ScreenRow[]),
    changedValue: () => ({}),
    answers: answerOf,
    // i18n-exempt: a catalog action's Activity line without doneSaid stays English (docs/i18n.md, "Saved facts")
    done: (v) => String(v.text),
  },
} as const satisfies Record<string, ActionLine>;
