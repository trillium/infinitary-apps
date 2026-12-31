import { z } from "zod";
import type { ActionLine } from "./actionLine";
import {
  type At,
  type FirstmateScroll,
  type FirstmateShow,
  type PlaceAnswer,
  placeAnswerSchema,
  type ScreenRow,
} from "./fork_screenMoves";

/** The point a first mate's ask names: exactly one of a fraction, heading, anchor or edge. */
const pointFields = {
  fraction: z.number().min(0).max(1).optional(),
  heading: z.string().trim().min(1).max(120).optional(),
  anchor: z.string().trim().min(1).max(100).optional(),
  edge: z.enum(["top", "end"]).optional(),
};
type PointFields = { fraction?: number; heading?: string; anchor?: string; edge?: "top" | "end" };

function pointOf(asked: PointFields): At | null {
  const points: At[] = [
    ...(asked.fraction !== undefined ? [{ fraction: asked.fraction }] : []),
    ...(asked.heading !== undefined ? [{ heading: asked.heading }] : []),
    ...(asked.anchor !== undefined ? [{ anchor: asked.anchor.replace(/^#/, "") }] : []),
    ...(asked.edge !== undefined ? [{ edge: asked.edge }] : []),
  ];
  return points.length === 1 ? (points[0] ?? null) : null;
}

// i18n-exempt: served to the first mate, a model, never shown
const ONE_POINT = "Name exactly one point: fraction (0 top to 1 end), heading, anchor or edge.";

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

/** The answer of a move: where the screen is now, which the first mate says in its reply. */
function placeOf(result: unknown): Record<string, unknown> | undefined {
  const value = placeAnswerSchema.safeParse((result as { value?: unknown })?.value);
  if (!value.success) return undefined;
  const { front, place, pinned }: PlaceAnswer = value.data;
  return {
    ...(front ? { front } : {}),
    ...(place ? { place } : {}),
    ...(pinned ? { pinned_by: pinned.by } : {}),
  };
}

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
    value: z.strictObject({
      screen: screenName,
      card: z.string().trim().min(1).max(256).optional(),
      task: z.string().trim().min(1).max(64).optional(),
      tab: z.string().trim().min(1).max(64).optional(),
      pin: z.boolean().optional(),
      at: z.strictObject(pointFields).optional(),
      instant: z.boolean().optional(),
    }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Open a card or a task's record on one of the captain's screens (a window or a web view page: current lists each by its id with what it shows and how far down) when they ask to see it or to be shown a part of it. screen is an id from current, browser, a computer's name or here; card is an open card's id, or task is a key with an optional tab (info, timeline, cards, files, activity, crewmate or browser). pin true holds it in front against cards that hold their place and a program's show until the captain presses a key, clicks or taps on that screen; at goes to a point as screen-scroll does. Say in your reply which screen you moved and where. It changes nothing else and needs the captain's switch Let programs move what your screens show; show-card and show-task open on the window the captain is at.",
    alwaysTrail: true,
    toRequest: (v) => {
      if ((v.card === undefined) === (v.task === undefined))
        // i18n-exempt: served to the first mate, a model, never shown
        throw new Error("Name a card or a task, not both and not neither.");
      const at = v.at ? pointOf(v.at as PointFields) : undefined;
      if (v.at && !at) throw new Error(ONE_POINT);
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
    answers: placeOf,
    trailOf: ([screen, move]) => {
      const shown = move as FirstmateShow;
      return { screen, shown: shown.card ?? shown.task, pin: shown.pin === true };
    },
    // i18n-exempt: a catalog action's Activity line without doneSaid stays English (docs/i18n.md, "Saved facts")
    done: (v) =>
      `showed ${String(v.shown)} on screen ${String(v.screen)}${v.pin ? " and held it" : ""}`,
  },
  "screen-scroll": {
    area: "general",
    tier: "asked",
    change: "inf:screens:scroll",
    current: "inf:screens:list",
    value: z.strictObject({
      screen: screenName,
      ...pointFields,
      instant: z.boolean().optional(),
    }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Scroll the card or record in front on one of the captain's screens to a point, smoothly, when they ask to be pointed at a part of it: screen as screen-show names it, and exactly one of fraction (0 top to 1 end), heading (its words, in any case; screen-place lists them), anchor (an element's id) or edge (top or end). It opens closed sections above the point, leaves space above it and marks it briefly; instant cuts the scroll, and the captain's wheel or a key stops it. The answer says where it stopped. Say in your reply what you scrolled to. Needs the captain's switch Let programs move what your screens show.",
    alwaysTrail: true,
    toRequest: (v) => {
      const to = pointOf(v as PointFields);
      if (!to) throw new Error(ONE_POINT);
      const move: FirstmateScroll = {
        move: "scroll",
        to,
        ...(v.instant ? { instant: true } : {}),
      };
      return [v.screen, move];
    },
    readValue: (current) => screensRead(current as ScreenRow[]),
    answers: placeOf,
    trailOf: ([screen, move]) => ({
      screen,
      to: JSON.stringify((move as FirstmateScroll).to),
    }),
    // i18n-exempt: a catalog action's Activity line without doneSaid stays English (docs/i18n.md, "Saved facts")
    done: (v) => `scrolled screen ${String(v.screen)} to ${String(v.to)}`,
  },
} as const satisfies Record<string, ActionLine>;
