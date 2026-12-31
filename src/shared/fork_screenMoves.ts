import { z } from "zod";

/**
 * The four moves a program makes on any screen (docs/screens.md, "Moving what a
 * screen shows"): list what each shows, show a card or a task's record, read
 * the place in it and scroll to a point. A move is one window run of a
 * `screen.*` command whose `target` carries the move as JSON, so it reaches a
 * window or a web view page by the id `screens` lists, through the route every
 * window run takes (`src/core/windowRunChannels.ts`).
 */

/** The contract change that adds `place` and `pinned` to `inf:screens:shown` and the moves (`src/shared/contract-changes/screen-moves.md`). */
export const SCREEN_MOVES = "screen-moves";

/** The window commands that carry a move; the keyboard catalog lists none of them. */
export const SCREEN_MOVE_COMMANDS = {
  show: "screen.show",
  place: "screen.place",
  scroll: "screen.scroll",
} as const;

export function isScreenMoveCommand(id: string): boolean {
  return (Object.values(SCREEN_MOVE_COMMANDS) as string[]).includes(id);
}

/** A fraction of a scroller's whole height, to two places. */
export function roundFraction(value: number): number {
  return Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
}

/** How far down the front card or record is: the view's top and bottom edges as fractions of everything it holds. */
export const placeSchema = z.strictObject({
  top: z.number().min(0).max(1),
  bottom: z.number().min(0).max(1),
  at_end: z.boolean(),
  /** The topmost heading in the view's upper third, else the last heading above it. */
  heading: z.string().max(200).optional(),
});
export type Place = z.infer<typeof placeSchema>;

/** Who holds a screen's front in place (`pinned`); the captain's own key, click or tap lifts it. */
export const pinnedSchema = z.strictObject({ by: z.string().min(1).max(64) });
export type Pinned = z.infer<typeof pinnedSchema>;

/** A point in what the front card or record holds. */
export const atSchema = z.union([
  z.strictObject({ fraction: z.number().min(0).max(1) }),
  z.strictObject({ heading: z.string().min(1).max(120) }),
  z.strictObject({ anchor: z.string().min(1).max(100) }),
  z.strictObject({ edge: z.enum(["top", "end"]) }),
]);
export type At = z.infer<typeof atSchema>;

/** The one point an ask names: how a tool or a catalog line asks for a fraction, heading, anchor or edge. */
export const pointArguments = {
  fraction: z.number().min(0).max(1).optional().describe("How far down, from 0 (top) to 1 (end)"),
  heading: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .optional()
    .describe("The words of a heading, in any case"),
  anchor: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .describe("The id of an element, without the #"),
  edge: z.enum(["top", "end"]).optional().describe("The top or the end"),
};

export type PointAsked = {
  fraction?: number;
  heading?: string;
  anchor?: string;
  edge?: "top" | "end";
};

/** The one point an ask names, or null when it names none or several. */
export function pointOf(asked: PointAsked): At | null {
  const points: At[] = [
    ...(asked.fraction !== undefined ? [{ fraction: asked.fraction }] : []),
    ...(asked.heading !== undefined ? [{ heading: asked.heading }] : []),
    ...(asked.anchor !== undefined ? [{ anchor: asked.anchor.replace(/^#/, "") }] : []),
    ...(asked.edge !== undefined ? [{ edge: asked.edge }] : []),
  ];
  return points.length === 1 ? (points[0] ?? null) : null;
}

/** Who makes a move: a connected program's name, or the captain's terminal. */
const byDefault = z.string().min(1).max(64);

export const moveSchema = z.discriminatedUnion("move", [
  z.strictObject({
    move: z.literal("show"),
    by: byDefault,
    card: z.string().min(1).max(256).optional(),
    task: z.string().min(1).max(64).optional(),
    tab: z.string().min(1).max(64).optional(),
    pin: z.boolean().optional(),
    at: atSchema.optional(),
    instant: z.boolean().optional(),
  }),
  z.strictObject({ move: z.literal("place"), headings: z.boolean().optional() }),
  z.strictObject({
    move: z.literal("scroll"),
    by: byDefault,
    to: atSchema,
    instant: z.boolean().optional(),
  }),
]);
export type ScreenMove = z.infer<typeof moveSchema>;

/** The `target` of a window run that carries `move`. */
export function encodeMove(move: ScreenMove): string {
  return JSON.stringify(move);
}

/** The move a `target` carries, or null when it is no move. */
export function decodeMove(target: string | undefined): ScreenMove | null {
  if (target === undefined) return null;
  try {
    const parsed = moveSchema.safeParse(JSON.parse(target));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * The name the first mate moves a screen under. It is the `by` of every move
 * it makes, so a pin it holds reads "first mate" in `screens` and a program's
 * show is refused naming it (`MOVE_WORDS.pinnedBy`).
 */
// i18n-exempt: the mover's name a program reads in screens, never shown in the window
export const FIRSTMATE_BY = "first mate";

/** The channels that move a screen as the first mate: only its catalog lines may run them. */
export const FIRSTMATE_MOVE_CHANNELS: ReadonlySet<string> = new Set([
  "inf:screens:show",
  "inf:screens:scroll",
]);

/** A move as the first mate asks it: the core names who makes it, so it carries no `by`. */
export const firstmateShowSchema = moveSchema.options[0].omit({ by: true });
export const firstmateScrollSchema = moveSchema.options[2].omit({ by: true });
export type FirstmateShow = z.infer<typeof firstmateShowSchema>;
export type FirstmateScroll = z.infer<typeof firstmateScrollSchema>;

/** What a place read answers in the run's `value`. */
export const placeAnswerSchema = z.strictObject({
  place: placeSchema.nullable(),
  front: z
    .strictObject({
      card: z.string().optional(),
      task: z.string().optional(),
      tab: z.string().optional(),
    })
    .nullable(),
  pinned: pinnedSchema.nullable(),
  headings: z
    .array(
      z.strictObject({
        text: z.string(),
        level: z.number().int().min(1).max(6),
        fraction: z.number().min(0).max(1).optional(),
        anchor: z.string().optional(),
      }),
    )
    .optional(),
});
export type PlaceAnswer = z.infer<typeof placeAnswerSchema>;

/**
 * The heading a place names: the topmost heading whose top is in the view's
 * upper third, else the last heading above the view. `top` and `bottom` are
 * the view's edges as fractions of what the scroller holds, as the headings'
 * own fractions are.
 */
export function headingInView(
  headings: readonly { text: string; fraction?: number }[],
  top: number,
  bottom: number,
): string | undefined {
  const third = top + (bottom - top) / 3;
  const placed = headings
    .flatMap((one) => (one.fraction === undefined ? [] : [{ text: one.text, at: one.fraction }]))
    .sort((a, b) => a.at - b.at);
  const inThird = placed.find((one) => one.at >= top - 1e-9 && one.at <= third);
  if (inThird) return inThird.text;
  return placed.filter((one) => one.at < top).at(-1)?.text;
}

/** The words a heading is found by: case, spacing and a trailing colon do not matter. */
function plain(words: string): string {
  return words
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[:.]+$/, "")
    .trim();
}

/**
 * The heading `words` name: one whose words are exactly those, else the first
 * that starts with them, else the first that holds them.
 */
export function headingNamed<T extends { text: string }>(
  headings: readonly T[],
  words: string,
): T | undefined {
  const wanted = plain(words);
  if (wanted === "") return undefined;
  return (
    headings.find((one) => plain(one.text) === wanted) ??
    headings.find((one) => plain(one.text).startsWith(wanted)) ??
    headings.find((one) => plain(one.text).includes(wanted))
  );
}

/** The scrollTop a point goes to, leaving `leave` pixels above it, within the scroller's reach. */
export function scrollTopFor(
  at: { fraction: number } | { offset: number } | { edge: "top" | "end" },
  scroller: { height: number; scrollHeight: number },
  leave: number,
): number {
  const end = Math.max(0, scroller.scrollHeight - scroller.height);
  if ("edge" in at) return at.edge === "top" ? 0 : end;
  const wanted = "fraction" in at ? at.fraction * scroller.scrollHeight - leave : at.offset - leave;
  return Math.min(end, Math.max(0, Math.round(wanted)));
}

/** One screen as `inf:screens:list` reads it (docs/screens.md, "Reading the screens"). */
export const screenRowSchema = z.strictObject({
  screen: z.string(),
  on: z.string(),
  ownName: z.string().optional(),
  kind: z.enum(["window", "phone", "browser"]),
  reach: z.enum(["watch", "full"]).optional(),
  record: z.strictObject({ task: z.string(), tab: z.string() }).optional(),
  place: placeSchema.optional(),
  pinned: pinnedSchema.optional(),
  card: z.string().nullable(),
  visible: z.boolean(),
  since: z.number(),
});

export type ScreenRow = z.infer<typeof screenRowSchema>;

/** The switch's own state, `Let programs move what your screens show` (Settings, Integrations). */
export const connectorMovesSchema = z.strictObject({ on: z.boolean() });
export type ConnectorMoves = z.infer<typeof connectorMovesSchema>;

// i18n-exempt: read by the connected program or a terminal, never shown in the window
export const MOVE_WORDS = {
  off: "Letting programs move what your screens show is off in Settings, Integrations, Connected services: Let programs move what your screens show. Only the person turns it on.",
  useTools:
    "The screen moves are the tools show, scroll and screens, which check the switch and who pinned what.",
  oneOf: "Name one point to scroll to: a fraction, a heading, an anchor, top or end.",
  noPoint: (words: string) =>
    `No heading in the front card or record reads "${words}"; place with headings lists them.`,
  noAnchor: (id: string) => `Nothing in the front card or record has the id #${id}.`,
  nothingFront: "That screen shows no card or task record to move in.",
  pinnedBy: (by: string) =>
    `${by} pinned what that screen shows. The person's own key, click or tap, or ${by}'s show with pin false, lifts it.`,
  firstMateOnly:
    "Moving a screen as the first mate is the first mate's own; a program uses the show and scroll tools and the terminal uses infinitary-axi screen.",
  needsCardOrTask: "show takes a card or a task, not both and not neither.",
  needsRead: (service: string) =>
    `${service} was not allowed to read cards, which headings need; fractions and the front card's id do not.`,
  noTab: (tab: string) =>
    `No tab ${tab}; a task shows info, timeline, cards, files, activity, crewmate or browser.`,
  slow: "The screen did not finish the move in time; screens says where it is now.",
  notMoved: "The screen did not move.",
  scrolled: "scrolled",
  shown: "shown",
} as const;
