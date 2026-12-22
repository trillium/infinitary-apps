import { readTrail } from "@core/interactionTrail/trailLog";
import type { BuildIdentity } from "@shared/buildIdentity";
import { clip } from "@shared/interactionTrail";
import {
  pageStateSchema,
  SCREEN_STATE_ERRORS,
  type ScreenState,
  type StateBuild,
} from "@shared/screenState";
import { redactLogText } from "@shared/webView";
import type { WindowRunAnswer, WindowRunAsk } from "@shared/windowRun";

/** One error a head kept since it started, before it is cut and redacted. */
export type KeptError = { at: number; message: string; stack?: string | undefined };

/** What the app around a page knows of the head: the page itself knows the rest. */
export type StateSources = {
  app: string;
  build: BuildIdentity;
  electron: string;
  system: string;
  /** How many files of a source run hold uncommitted edits; undefined when it cannot be read. */
  uncommitted: () => Promise<number | undefined>;
  /** The window that answered, as the system draws it; none while no window is open. */
  frame: () => { width: number; height: number; fullScreen: boolean } | undefined;
  /** The errors since the app started, oldest first: the window's trail, or for the web view's page its client log. */
  errors: (page: "window" | "browser", logPage?: string) => KeptError[];
};

const MESSAGE_MAX = 500;
const STACK_MAX = 1_000;

/**
 * An error as a head reports it: cut, with a secret-looking word redacted
 * the way the web view redacts a page's log (`redactLogText`), and this
 * computer's home folder written as `~`. A card's words never enter it:
 * the trail's error notes hold the error's own message and stack.
 */
export function reportedError(error: KeptError, home: string): ScreenState["errors"][number] {
  const clean = (text: string) =>
    redactLogText(home.length > 1 ? text.split(home).join("~") : text);
  return {
    at: error.at,
    message: clip(clean(error.message), MESSAGE_MAX),
    ...(error.stack ? { stack: clip(clean(error.stack), STACK_MAX) } : {}),
  };
}

/**
 * Answers the state ask (`screen-state.md`) from the page's own answer and
 * what the app around it knows; every other ask goes to the page as it was.
 * The page's `ran: false` answer, such as a window that is not drawn yet,
 * rejects with its own words.
 */
export function windowStateRuns(
  ask: (asked: WindowRunAsk) => Promise<WindowRunAnswer>,
  sources: StateSources,
  home: string,
): (asked: WindowRunAsk) => Promise<WindowRunAnswer> {
  return async (asked) => {
    if (asked.kind !== "state") return ask(asked);
    const answer = await ask(asked);
    if ("ran" in answer) throw new Error(answer.message);
    const page = pageStateSchema.parse(answer);
    const onPage = asked.screen === "browser";
    const frame = onPage ? undefined : sources.frame();
    const build: StateBuild = {
      app: sources.app,
      ...(sources.build.commit ? { commit: sources.build.commit } : {}),
      origin: sources.build.source ? "source" : "release",
      ...(page.page ? { page: page.page } : {}),
      electron: sources.electron,
      system: sources.system,
    };
    if (sources.build.source) {
      const uncommitted = await sources.uncommitted();
      if (uncommitted !== undefined) build.uncommitted = uncommitted;
    }
    return {
      screen: page.screen,
      build,
      window: { ...page.window, ...frame },
      showing: page.showing,
      link: page.link,
      errors: sources
        .errors(onPage ? "browser" : "window", page.logPage)
        .slice(-SCREEN_STATE_ERRORS)
        .map((error) => reportedError(error, home)),
    } satisfies ScreenState;
  };
}

/** The error lines the web view kept from one page alone, by the page's own log id; another page's lines and lines that are not errors are left out. */
export function webPageErrors(
  lines: readonly { at: number; page: string; level: string; text: string }[],
  logPage: string | undefined,
): KeptError[] {
  return lines
    .filter((line) => line.level === "error" && line.page === logPage)
    .map((line) => ({ at: line.at, message: line.text }));
}

/** The errors the window raised since `since`, from the interaction trail's file: the window's side only, oldest first. */
export function windowTrailErrors(path: string, since: number): KeptError[] {
  const errors: KeptError[] = [];
  for (const record of readTrail(path, since))
    if (record.kind === "error" && record.side === "window")
      errors.push({ at: record.at, message: record.message, stack: record.stack });
  return errors;
}
