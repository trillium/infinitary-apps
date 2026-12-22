import { z } from "zod";
import { trailHookSchema, trailWindowStateSchema } from "./interactionTrail";
import { screenIdSchema } from "./screens";

/**
 * What the first mate reads of each head (`app_state` read `screens`, docs/screens.md,
 * "Reading a head's state"): a head is one desktop window, one web view page
 * or one phone app. A bare read answers from what the home holds; one head
 * named is asked for its own live state with the window ask `inf:window:screen-state`.
 */

/** The contract change that lets the core ask a window for its state (`src/shared/contract-changes/screen-state.md`). */
export const SCREEN_STATE = "screen-state";

/** How long the core waits for a head's own state before the read gives its bare row and says so. */
export const SCREEN_STATE_WAIT_MS = 10_000;

/** The most recent errors a head reports: those since its app started. */
export const SCREEN_STATE_ERRORS = 20;

const commitSchema = z.string().regex(/^[a-f0-9]{40,64}$/);

/** The build one head runs, as its own app says it. */
export const stateBuildSchema = z.strictObject({
  app: z.string().min(1).max(64),
  /** A release's commit from its source index, or a source run's: absent when the build names none. */
  commit: commitSchema.optional(),
  origin: z.enum(["release", "source"]),
  /** For a source run: how many files hold edits that no commit has, read when asked; absent when unread. */
  uncommitted: z.number().int().nonnegative().optional(),
  /** The commit the page's own code was built from, which differs from `commit` when the page loaded before an update. */
  page: commitSchema.optional(),
  electron: z.string().max(32).optional(),
  system: z.string().max(80).optional(),
});
export type StateBuild = z.infer<typeof stateBuildSchema>;

export const stateWindowSchema = z.strictObject({
  /** The window's size on its screen, in pixels; absent for a page in a browser. */
  width: z.number().int().nonnegative().optional(),
  height: z.number().int().nonnegative().optional(),
  /** The size of what the app draws inside it. */
  appWidth: z.number().int().nonnegative(),
  appHeight: z.number().int().nonnegative(),
  focused: z.boolean(),
  hidden: z.boolean(),
  fullScreen: z.boolean().optional(),
  theme: z.enum(["light", "dark"]),
});

export const stateShowingSchema = z.strictObject({
  /** The interaction trail's window state: view, Settings section, stage view, shown entry, card count, card list. */
  window: trailWindowStateSchema,
  /** What the stage's front entry is, with its id: ids only, never words. */
  entry: z.strictObject({ kind: trailHookSchema, id: trailHookSchema }).optional(),
  /** The task whose record is open, and the tab it shows. */
  task: trailHookSchema.optional(),
  tab: trailHookSchema.optional(),
  conversation: z.boolean(),
  /** The side panels open, by id. */
  panels: z.array(trailHookSchema).max(16),
  /** The sheet open over the window, by its kind. */
  sheet: trailHookSchema.optional(),
});

export const stateLinkSchema = z.strictObject({
  state: z.enum(["live", "catching-up", "out-of-reach"]),
  /** When it last heard from the first mate it shows, in milliseconds since the epoch. */
  lastHeard: z.number().int().nonnegative().optional(),
  /** The welcomes since the app started: the first, and one for each return after a drop. */
  welcomes: z.number().int().nonnegative(),
  replaying: z.boolean(),
  /** The two first mates are too far apart in version to change things. */
  tooFarApart: z.boolean(),
  /** The first mate's version as this head reads it. */
  homeVersion: z.string().max(64).optional(),
});

export const stateErrorSchema = z.strictObject({
  at: z.number().int().nonnegative(),
  message: z.string().max(500),
  stack: z.string().max(1_000).optional(),
});

/**
 * The page of a head answers for itself (`inf:keyboard:run-asked`, kind
 * `state`): what only the page knows. The app around it adds the build,
 * the window's frame and the errors (`StateFacts`).
 */
export const pageStateSchema = z.strictObject({
  /** The screen the page is, so a read can tell which of an app's windows answered. */
  screen: screenIdSchema,
  page: commitSchema.optional(),
  /** For a web page: its id in the web view's kept log lines, which keeps another page's errors out of its answer. */
  logPage: z.string().max(36).optional(),
  window: stateWindowSchema,
  showing: stateShowingSchema,
  link: stateLinkSchema,
});
export type PageState = z.infer<typeof pageStateSchema>;

/** A head's whole answer to `inf:window:screen-state`. */
export const screenStateSchema = z.strictObject({
  screen: screenIdSchema,
  build: stateBuildSchema,
  window: stateWindowSchema,
  showing: stateShowingSchema,
  link: stateLinkSchema,
  errors: z.array(stateErrorSchema).max(SCREEN_STATE_ERRORS),
});
export type ScreenState = z.infer<typeof screenStateSchema>;

// i18n-exempt: kinds named in an answer to the first mate, never shown
export const screenKindSchema = z.enum(["window", "web page", "phone"]);
export type ScreenKind = z.infer<typeof screenKindSchema>;

/** What a hello said of the build, read by the home as the bare row shows it. */
export const rowBuildSchema = z.union([
  z.strictObject({ said: z.literal(false) }),
  z.strictObject({
    said: z.literal(true),
    app: z.string().max(64).optional(),
    commit: commitSchema.optional(),
    origin: z.enum(["release", "source"]).optional(),
    /** Whether the home runs this very build (`compareBuilds`); absent when the build said too little to tell. */
    sameAsHome: z.boolean().optional(),
  }),
]);

/** One head as the bare read lists it. */
export const screenRowSchema = z.strictObject({
  /** Its screen id; absent for a device out of reach that never said one. */
  screen: screenIdSchema.optional(),
  /** The computer or phone it is on, by the name the person gave it. */
  on: z.string().max(128),
  kind: screenKindSchema,
  // i18n-exempt: a state named in an answer to the first mate, never shown
  reach: z.enum(["live", "out of reach"]),
  /** For a live head: when its connection was welcomed, or it first said what it shows. */
  since: z.number().int().nonnegative().optional(),
  build: rowBuildSchema,
  /** The open card it draws in front. */
  card: z
    .strictObject({ id: z.string().max(256), title: z.string().max(200).optional() })
    .nullable(),
  onView: z.boolean(),
  /** When it last said what it shows. */
  lastReport: z.number().int().nonnegative().optional(),
  /** Whether this head can be asked for its own state: its hello lists `screen-state`. */
  asks: z.boolean(),
  /** For a named read: what happened asking it. */
  note: z.string().max(400).optional(),
});
export type ScreenRow = z.infer<typeof screenRowSchema>;

export const screenStatesSchema = z.strictObject({
  /** The first mate's own computer and the build it runs. */
  home: z.strictObject({
    computer: z.string().max(128),
    app: z.string().max(64).nullable(),
    commit: commitSchema.nullable(),
    origin: z.enum(["release", "source"]),
  }),
  screens: z.array(screenRowSchema).max(64),
  /** For a named read: the head's own answer, absent with `note` on its row saying why. */
  asked: z
    .strictObject({
      screen: screenIdSchema.optional(),
      state: screenStateSchema.optional(),
    })
    .optional(),
});
export type ScreenStates = z.infer<typeof screenStatesSchema>;

/** The request: no screen reads every head's row; a screen id or a screen's words asks that one. */
export const screenStateRequestSchema = z.strictObject({
  screen: z.string().min(1).max(80).optional(),
});
export type ScreenStateRequest = z.infer<typeof screenStateRequestSchema>;

// i18n-exempt: answers served to the first mate, a model, never shown
export const SCREEN_STATE_WORDS = {
  notUp: (screen: string) =>
    `No head is named ${screen}: the bare read lists the heads up now, by screen id and computer name.`,
  several: (screen: string) =>
    `More than one head is on ${screen}; name one by its screen id from the bare read.`,
  older: (on: string) =>
    `Infinitary on ${on} runs an app from before the state read, so it was not asked; its row is what its hello said. Update it there to read more.`,
  phone: (on: string) =>
    `The Infinitary app on ${on} does not answer a state ask yet; its row is what the home holds.`,
  noAnswer: (on: string) =>
    `Infinitary on ${on} did not answer within ${SCREEN_STATE_WAIT_MS / 1000} seconds; its row is what the home holds.`,
  badAnswer: (on: string) =>
    `Infinitary on ${on} answered in a way this computer does not read; its row is what the home holds.`,
  notReached: (on: string) =>
    `Infinitary on ${on} is not connected now; its row is what the home last held.`,
  noWindow: (on: string) =>
    `Infinitary on ${on} is connected but has no window open to ask; its row is what the home holds.`,
  otherPage: (asked: string, answered: string) =>
    `${asked} was asked, and ${answered}, another page of the same app, answered; the app asks the one in front.`,
} as const;
