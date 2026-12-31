import { randomUUID } from "node:crypto";
import { shellEffectSchema } from "@shared/cards";
import { hostActSchema } from "@shared/fork_hostActs";
import { isScreenMoveCommand } from "@shared/fork_screenMoves";
import { commandEntry, isPanelCommandId } from "@shared/keyboard";
import { isPageScreenId } from "@shared/screens";
import {
  BROWSER_SCREEN,
  WINDOW_RUN_WAIT_MS,
  WINDOW_RUN_WORDS,
  WINDOW_SCREEN_PREFIX,
  type WindowRunAnswer,
  type WindowRunAsk,
  type WindowRunAsked,
  windowRunAnswerSchema,
} from "@shared/windowRun";

/**
 * Whether a page that only watches may be moved by a command: one the catalog
 * marks to navigate or to view, or a panel's, which only navigates. Any other
 * is a press, which follows the page's reach (docs/web-view.md, "What a page may ask").
 */
function watchersMayRun(id: string): boolean {
  // A screen move only changes what the page shows, never what a person made.
  if (isScreenMoveCommand(id)) return true;
  const risk = commandEntry(id)?.risk;
  return risk === undefined ? isPanelCommandId(id) : risk === "navigate" || risk === "view";
}

/** Whether a screen word is a page's or a window's id, which a run goes to alone. */
function runsOnAnId(screen: string): boolean {
  return isPageScreenId(screen) || screen.startsWith(WINDOW_SCREEN_PREFIX);
}

/** The window asks the shell page answers: a command's run, the list of them, and what a program's press opens. */
export type PageAsk = "inf:window:run" | "inf:window:commands" | "inf:window:open";

export function isPageAsk(asked: string): asked is PageAsk {
  return (
    asked === "inf:window:run" || asked === "inf:window:commands" || asked === "inf:window:open"
  );
}

/**
 * The ask the shell page or the web view's page hears for a window ask's
 * words: the command, whether to front it, the screen (`here`, `browser`, a
 * page's id or a window's id) and the target a go-to command goes to (`window-run-screens.md`), or the
 * effect of a program's press (`connector-every-button.md`).
 */
export function askOf(asked: PageAsk, args: readonly unknown[]): WindowRunAsk {
  if (asked === "inf:window:open") {
    // An admin program's act of this window's own program rides the ask's second word.
    const host = args[1] === undefined ? {} : { host: hostActSchema.parse(args[1]) };
    return args[0] === null || args[0] === undefined
      ? { kind: "open", ...host }
      : { kind: "open", effect: shellEffectSchema.parse(args[0]), ...host };
  }
  const named = args[asked === "inf:window:run" ? 2 : 0];
  // `browser`, a page's id or a window's id; `here` and every other word is the window that hears the ask.
  const screen =
    typeof named === "string" && (named === BROWSER_SCREEN || runsOnAnId(named))
      ? { screen: named }
      : {};
  if (asked === "inf:window:commands") return { kind: "list", ...screen };
  return {
    kind: "run",
    command: String(args[0]),
    ...(args[1] === true ? { front: true } : {}),
    ...(typeof args[3] === "string" ? { target: args[3] } : {}),
    ...(args[4] === true ? { dry: true } : {}),
    ...screen,
  };
}

/** The page one ask goes to: a main window's, which hears one live frame. */
export type RunPage = { isDestroyed(): boolean; send(channel: string, payload: unknown): void };

/**
 * Window commands asked from outside the window (`infinitary-axi window`,
 * docs/keyboard.md, "From outside the window"): the shell page of the main
 * window answers each ask by its id, because only the page knows what the
 * window shows, so which commands can run now. One ask goes to one page: the
 * web view's page or the window its id names, else the focused main window's,
 * else the first; the page's own answer, by the ask's id, resolves it, and an ask the page does not answer in time
 * rejects, since the command may or may not have run.
 */
export class WindowRuns {
  private readonly waiting = new Map<string, (answer: WindowRunAnswer) => void>();

  constructor(
    private readonly options: {
      /** The page to ask: the focused main window's, else the first main window's. */
      page: () => RunPage | undefined;
      /**
       * Brings the window to the front, for an ask that names `front`: the one
       * `window` names, else the one the ask goes to. A window kept hidden
       * stays hidden (`controlWindow`).
       */
      front?: (window?: RunPage) => void;
      /**
       * The web view's page for an ask that names the browser (`page` undefined: the one used
       * last) or a page by its id: its `send` pushes to that one page, and `reach` is what it may do.
       */
      browser?: (page?: string) => { page: RunPage; reach: "watch" | "full" } | undefined;
      /** The window that reported a window screen id, for an ask that names one alone. */
      windowPage?: (screen: string) => RunPage | undefined;
      /** Waits; a test plays the clock. */
      wait?: (ms: number, then: () => void) => void;
    },
  ) {}

  ask = (ask: WindowRunAsk): Promise<WindowRunAnswer> => {
    const named = ask.kind === "run" || ask.kind === "list" ? ask.screen : undefined;
    const onWindow = named?.startsWith(WINDOW_SCREEN_PREFIX) === true;
    const onBrowser = named !== undefined && !onWindow;
    const browser = onBrowser
      ? this.options.browser?.(named === BROWSER_SCREEN ? undefined : named)
      : undefined;
    // The core reads these words as a closed screen and answers in its own (`notReached`).
    if (onBrowser && !browser) return Promise.reject(new Error(WINDOW_RUN_WORDS.noBrowser));
    // A window by its id is that window alone, never the focused one (docs/screens.md).
    const own = onWindow ? this.options.windowPage?.(named) : undefined;
    if (onWindow && !own) return Promise.reject(new Error(WINDOW_RUN_WORDS.noPage));
    // A page that only watches takes what moves or shows; a press follows its reach.
    if (browser?.reach === "watch" && ask.kind === "run" && !watchersMayRun(ask.command))
      return Promise.resolve({ ran: false, message: WINDOW_RUN_WORDS.watchOnly(ask.command) });
    const page = browser?.page ?? own ?? this.options.page();
    if (!page || page.isDestroyed()) return Promise.reject(new Error(WINDOW_RUN_WORDS.noPage));
    // Fronted before the page hears the ask, so a focus move lands in a window that is in front.
    if (ask.kind === "run" && ask.front) this.options.front?.(own);
    const asked: WindowRunAsked = { id: randomUUID(), ask };
    return new Promise<WindowRunAnswer>((resolve, reject) => {
      this.waiting.set(asked.id, resolve);
      (this.options.wait ?? ((ms, then) => setTimeout(then, ms).unref?.()))(
        WINDOW_RUN_WAIT_MS,
        () => {
          if (this.waiting.delete(asked.id)) reject(new Error(WINDOW_RUN_WORDS.noAnswer));
        },
      );
      page.send("inf:keyboard:run-asked", asked);
    });
  };

  /** The page's answer; one for an ask not waiting, or one that does not parse, changes nothing. */
  answered(id: string, answer: unknown): void {
    const parsed = windowRunAnswerSchema.safeParse(answer);
    const resolve = this.waiting.get(id);
    if (!resolve || !parsed.success) return;
    this.waiting.delete(id);
    resolve(parsed.data);
  }
}
