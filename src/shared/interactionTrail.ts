import { z } from "zod";

/**
 * The interaction trail (docs/interaction-trail.md): what a press in the
 * window led to, written as records on each side it reached - the window,
 * this computer's app, and the first mate's home it controls - under one
 * correlation id, so a press that seemed to do nothing can be shown.
 */

/** How long after a press the requests it starts still belong to it. */
export const TRAIL_SETTLE_MS = 1_000;

/** How long a press's requests may run before its outcome is written without them. */
export const TRAIL_OUTCOME_WAIT_MS = 30_000;

/** How far back an export reaches. */
export const TRAIL_EXPORT_MINUTES = 10;

/** The most records one side hands an export: the newest are kept. */
export const TRAIL_EXPORT_MAX_RECORDS = 4_000;

export const TRAIL_MESSAGE_MAX = 500;
export const TRAIL_STACK_MAX = 4_000;

/** The export file's own name for its shape, which a reader checks first. */
export const TRAIL_FORMAT = "infinitary-interaction-trail";
export const TRAIL_FORMAT_VERSION = 1;

/** A correlation id: 16 lowercase hex digits, minted by the window at the press. */
export const trailIdSchema = z.string().regex(/^[a-f0-9]{16}$/);
export type TrailId = z.infer<typeof trailIdSchema>;

/**
 * An id the window reads off its own markup - a card's, a task's, a panel's,
 * a stage entry's - never words: a value with a space, or longer than an id
 * runs, is not one.
 */
export const trailHookSchema = z.string().regex(/^[\w.:\-/@]{1,128}$/);

/**
 * The control pressed, as its markup names it: its tag, then its role, id
 * and the app's own data hooks with their values, such as
 * `button[data-key-command=board.show-card]`. Never its words.
 */
export const trailElementSchema = z.string().regex(/^[\w.:\-/@#=[\]]{1,240}$/);

const atSchema = z.number().int().nonnegative();
const messageSchema = z.string().max(TRAIL_MESSAGE_MAX);

/**
 * What the window showed when the press came: its view, the Settings
 * section when Settings is open, the stage entry shown, how many cards its
 * stack holds, whether the card list is open, and whether the press's
 * target was in the window at all.
 */
export const trailWindowStateSchema = z.strictObject({
  view: trailHookSchema,
  settings: trailHookSchema.optional(),
  /** The stage's view: the stack, the list or the conversation. */
  center: trailHookSchema.optional(),
  shown: trailHookSchema.optional(),
  cards: z.number().int().nonnegative(),
  listOpen: z.boolean(),
  target: z.enum(["in-window", "not-in-window"]).optional(),
});
export type TrailWindowState = z.infer<typeof trailWindowStateSchema>;

/** What a press aimed at: the card or task its control belongs to, as ids. */
export const trailTargetSchema = z.strictObject({
  card: trailHookSchema.optional(),
  task: trailHookSchema.optional(),
});
export type TrailTarget = z.infer<typeof trailTargetSchema>;

export const TRAIL_RESULTS = ["success", "no-op", "error"] as const;
export type TrailResult = (typeof TRAIL_RESULTS)[number];

const interactionNote = z.strictObject({
  kind: z.literal("interaction"),
  id: trailIdSchema,
  at: atSchema,
  /** A press in the window's own page, or a gesture a panel's or card's frame sent. */
  via: z.enum(["press", "frame"]),
  element: trailElementSchema,
  card: trailHookSchema.optional(),
  task: trailHookSchema.optional(),
  panel: trailHookSchema.optional(),
  region: trailHookSchema.optional(),
  state: trailWindowStateSchema,
});

const handlerNote = z.strictObject({
  kind: z.literal("handler"),
  id: trailIdSchema,
  at: atSchema,
  /** A request the window sent the app (`call`), or an action a frame raised (`frame`). */
  via: z.enum(["call", "frame"]),
  action: z.string().min(1).max(128),
  /** The card or task a frame's action names, which the app asks the home about. */
  card: trailHookSchema.optional(),
  task: trailHookSchema.optional(),
  /**
   * What the window showed when a frame's action named a card or task under
   * a press already begun, such as the board's Show the card after its
   * click: the press itself knew only the frame around it.
   */
  state: trailWindowStateSchema.optional(),
});

const outcomeNote = z.strictObject({
  kind: z.literal("outcome"),
  id: trailIdSchema,
  at: atSchema,
  result: z.enum(TRAIL_RESULTS),
  message: messageSchema,
  calls: z.number().int().nonnegative(),
  state: trailWindowStateSchema.optional(),
});

const errorNote = z.strictObject({
  kind: z.literal("error"),
  id: trailIdSchema.optional(),
  at: atSchema,
  message: messageSchema,
  stack: z.string().max(TRAIL_STACK_MAX).optional(),
  /** For an error that came while no press was settling: how long after the last one. */
  sinceLastPressMs: z.number().int().nonnegative().optional(),
});

/**
 * What the window writes (`inf:trail:note`): the press, each handler it
 * led to, the press's outcome, and an error the window raised. The app adds
 * the side and the environment before it keeps one; the app and the home
 * write handlers and outcomes of their own in the same shapes.
 */
export const trailNoteSchema = z.discriminatedUnion("kind", [
  interactionNote,
  handlerNote,
  outcomeNote,
  errorNote,
]);
export type TrailNote = z.infer<typeof trailNoteSchema>;

/**
 * Which first mate's home this side controls, as that home said of itself,
 * or why it is not known: a record written before the home's version was
 * read says so rather than guessing.
 */
export const trailControlledSchema = z.union([
  z.strictObject({
    app: z.string().max(64),
    contract: z.string().max(32),
    platform: z.string().max(32),
  }),
  z.strictObject({ unread: messageSchema }),
]);
export type TrailControlled = z.infer<typeof trailControlledSchema>;

/**
 * The stamp on every record: this copy's version and build, its system,
 * and the controlled home's version.
 */
export const trailEnvSchema = z.strictObject({
  app: z.string().max(64),
  /** A release's commit, `source` or `source <commit>` for a run from source, or `unknown`. */
  build: z.string().max(80),
  /** The system and its version, such as `darwin 26.1 arm64`. */
  os: z.string().max(80),
  controlled: trailControlledSchema,
});
export type TrailEnv = z.infer<typeof trailEnvSchema>;

/**
 * What the home said of a press's target when the press came: whether
 * the card it names is in the home's stack, and for a task its open cards
 * and the card it waits on there.
 */
export const trailProbeSchema = z.union([
  z.strictObject({
    card: z.enum(["present", "absent"]).optional(),
    /** The home knows the task; when it could not read it, `taskUnread` says why. */
    task: z.literal("present").optional(),
    taskUnread: messageSchema.optional(),
    taskCards: z.array(trailHookSchema).max(20).optional(),
    waitingCard: trailHookSchema.nullable().optional(),
    waitingCardPresent: z.boolean().optional(),
  }),
  z.strictObject({ unread: messageSchema }),
]);
export type TrailProbe = z.infer<typeof trailProbeSchema>;

export const TRAIL_SIDES = ["window", "app", "home"] as const;
export type TrailSide = (typeof TRAIL_SIDES)[number];

const stamped = { side: z.enum(TRAIL_SIDES), env: trailEnvSchema };

/** One kept record: a window's note, or a record the app or the home wrote, with its stamp. */
export const trailRecordSchema = z.discriminatedUnion("kind", [
  interactionNote.extend(stamped),
  handlerNote.extend(stamped),
  outcomeNote.extend(stamped),
  errorNote.extend(stamped),
  /** What the home said of a press's target, which the app asked when the press came. */
  z.strictObject({
    kind: z.literal("snapshot"),
    id: trailIdSchema,
    at: atSchema,
    target: trailTargetSchema,
    home: trailProbeSchema,
    ...stamped,
  }),
]);
export type TrailRecord = z.infer<typeof trailRecordSchema>;

/** The home's answer to `inf:trail:records`: its own records since a moment. */
export const trailRecordsSchema = z.object({
  records: z.array(trailRecordSchema).max(TRAIL_EXPORT_MAX_RECORDS),
});

/** What `inf:trail:export` answers: the file's name in Downloads and what it holds. */
export const trailExportedSchema = z.strictObject({
  savedAs: z.string().min(1).max(256),
  records: z.number().int().nonnegative(),
  /** Why the home's records are missing from the file, when they are. */
  homeMissing: messageSchema.optional(),
});
export type TrailExported = z.infer<typeof trailExportedSchema>;

/**
 * A request a press led to, and how it ended: answered, answered `false`
 * (`declined`, as a frame's pointing whose target is gone answers), or failed.
 */
export type TrailCall = { action: string; ok: boolean; declined?: boolean; error?: string };

/**
 * A press's outcome from what it led to: an error when a request it started
 * failed or the window raised one; a success when a request answered; a
 * no-op naming them when every request it started declined, whatever else
 * moved in the window; with no request, a success when the window changed
 * and otherwise a no-op, the outcome a press that seemed to do nothing leaves.
 */
export function trailOutcomeOf(
  calls: readonly TrailCall[],
  changed: boolean,
  raised?: string,
): { result: TrailResult; message: string } {
  if (raised) return { result: "error", message: clip(raised) };
  const failed = calls.find((call) => !call.ok);
  if (failed)
    return { result: "error", message: clip(`${failed.action}: ${failed.error ?? "failed"}`) };
  const answered = calls.filter((call) => !call.declined);
  if (answered.length > 0)
    return {
      result: "success",
      // i18n-exempt: a trail record's words, read in the exported file, never shown in the window
      message: clip(`${answered.map((call) => call.action).join(", ")} answered`),
    };
  if (calls.length > 0)
    return {
      result: "no-op",
      message: clip(
        // i18n-exempt: a trail record's words, read in the exported file, never shown in the window
        `${calls.map((call) => call.action).join(", ")} answered false${changed ? ", though the window changed" : " and nothing in the window changed"}`,
      ),
    };
  // i18n-exempt: a trail record's words, read in the exported file, never shown in the window
  if (changed) return { result: "success", message: "the window changed without a request" };
  // i18n-exempt: a trail record's words, read in the exported file, never shown in the window
  return { result: "no-op", message: "no request left the window and nothing in it changed" };
}

/** A message cut to what a record keeps. */
export function clip(text: string, most = TRAIL_MESSAGE_MAX): string {
  return text.length <= most ? text : `${text.slice(0, most - 1)}…`;
}

/** A press in the window as the page reads it (docs/interaction-trail.md). */
export type TrailPress = Omit<Extract<TrailNote, { kind: "interaction" }>, "kind" | "id" | "at">;

/**
 * The window's interaction trail (docs/interaction-trail.md): the page
 * reports each press and what it saw after it; the bridge ties the requests
 * the press started to it and writes its outcome.
 */
export type WindowTrail = {
  /** Whether this window keeps a trail: the app's own windows do, a browser page does not. */
  kept: boolean;
  /** A press came: its correlation id. */
  begin: (press: TrailPress) => string;
  /** The press whose settle window is open now, if any. */
  pressing: () => string | null;
  /** The press's settle window passed: whether the window changed, and what it showed then. */
  settle: (id: string, seen: { changed: boolean; state: TrailWindowState }) => void;
  /**
   * A frame raised an action under the press, naming its target and what the
   * window showed of it: a token to say how it ended, or null when the press is over.
   */
  frameStep: (
    id: string,
    action: string,
    target?: TrailTarget,
    state?: TrailWindowState,
  ) => string | null;
  frameDone: (
    token: string,
    answer: { ok: true; declined?: boolean } | { ok: false; error: string },
  ) => void;
  /** The window raised an error: tied to the press settling now, if one is. */
  error: (message: string, stack?: string) => void;
  /** The last minutes of the trail as one file in Downloads. */
  export: () => Promise<TrailExported>;
};
