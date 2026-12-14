import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { writePrivate } from "@core/devices/identity";
import {
  type WebViewReachChoice,
  type WebViewState,
  webViewReachSchema,
  webViewStateSchema,
} from "@shared/webViewSetting";
import { z } from "zod";
import { defaultReach, readSavedWebView, type WebViewControl } from "./control";

/**
 * How a window beside a command shows and sets that command's web view
 * (docs/web-view.md, "A window beside a command"). The command serves it; the
 * window starts no second server. They talk through two files of this
 * account's own under `<data folder>/web-view/`, readable by it alone, like
 * the link key beside them: `state.json`, which the command rewrites at each
 * change, links and their token included, and `ask.json`, which the window
 * writes and the command takes. They are read by this computer's window
 * through its host channels, which a browser page is refused.
 */
const STATE_FILE = "state.json";
const ASK_FILE = "ask.json";
/** How often the command looks for an ask. */
const ASK_POLL_MS = 500;
/** How long the window waits for the command to answer an ask. */
const ANSWER_WAIT_MS = 15_000;
const ANSWER_POLL_MS = 100;

const stateFileSchema = z.object({
  /** The command that wrote it, so a file left by one that ended is not read as live. */
  pid: z.number().int(),
  /** The last ask the command answered. */
  answered: z.string().nullable(),
  state: webViewStateSchema,
});

const askSchema = z.object({
  id: z.string().min(1),
  on: z.boolean().optional(),
  reach: webViewReachSchema.optional(),
  keyless: z.boolean().optional(),
});
type Ask = z.infer<typeof askSchema>;

const dirOf = (dataDir: string) => join(dataDir, "web-view");

function aliveProcess(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (caught) {
    return (caught as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The command's side: writes its state for the window beside it, and removes it on quit. */
export function statePublisher(dataDir: string) {
  const file = join(dirOf(dataDir), STATE_FILE);
  return {
    write(state: WebViewState, answered: string | null = null) {
      try {
        mkdirSync(dirOf(dataDir), { recursive: true, mode: 0o700 });
        writePrivate(file, JSON.stringify({ pid: process.pid, answered, state }));
      } catch {
        // A window beside this command then shows the web view as it last read it.
      }
    },
    remove() {
      rmSync(file, { force: true });
    },
  };
}

/**
 * The command's side of an ask: takes the one `ask.json` holds, applies it
 * through the command's own control in order, and answers it in the state
 * file. Returns what stops the watch.
 */
export function watchAsks(options: {
  dataDir: string;
  control: WebViewControl;
  publisher: ReturnType<typeof statePublisher>;
  intervalMs?: number;
}): () => void {
  const file = join(dirOf(options.dataDir), ASK_FILE);
  // An ask left from before this run started was meant for a run that is gone.
  rmSync(file, { force: true });
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    let ask: Ask;
    try {
      ask = askSchema.parse(JSON.parse(readFileSync(file, "utf8")));
    } catch {
      return;
    }
    rmSync(file, { force: true });
    busy = true;
    void (async () => {
      try {
        if (ask.reach !== undefined) await options.control.setReach(ask.reach);
        if (ask.on !== undefined) await options.control.set(ask.on);
        if (ask.keyless !== undefined) await options.control.setKeyless(ask.keyless);
      } finally {
        options.publisher.write(options.control.state(), ask.id);
        busy = false;
      }
    })();
  }, options.intervalMs ?? ASK_POLL_MS);
  timer.unref();
  return () => clearInterval(timer);
}

/**
 * A window beside a command (one that runs no first mate of its own): reads
 * the command's web view and asks it to change. The reach and switch a
 * command saves are in the same `web-view.json`, which only the command writes.
 */
export function besideWebViewControl(options: {
  dataDir: string;
  /** Waits for an answer, in tests shorter. */
  answerWaitMs?: number;
}): Pick<WebViewControl, "state" | "set" | "setReach" | "setKeyless"> {
  const stateFile = join(dirOf(options.dataDir), STATE_FILE);
  const askFile = join(dirOf(options.dataDir), ASK_FILE);
  const savedFile = join(options.dataDir, "web-view.json");

  const read = () => {
    try {
      const found = stateFileSchema.parse(JSON.parse(readFileSync(stateFile, "utf8")));
      return aliveProcess(found.pid) ? found : null;
    } catch {
      return null;
    }
  };

  const state = (): WebViewState => {
    const found = read();
    if (found) return { ...found.state, beside: true };
    // No command has told its state: the web view is not listening, and what it would
    // do reads from the file the command saves.
    const saved = readSavedWebView(savedFile);
    const reach = saved.reach ?? defaultReach(true);
    return {
      on: false,
      saved: saved.on ?? true,
      fromLaunch: false,
      reach,
      savedReach: reach,
      beside: true,
      addresses: [],
      links: [],
      phoneLink: null,
      problem: null,
      keyless: saved.keyless,
    };
  };

  async function ask(change: Omit<Ask, "id">): Promise<WebViewState> {
    const id = randomBytes(8).toString("hex");
    mkdirSync(dirOf(options.dataDir), { recursive: true, mode: 0o700 });
    writePrivate(askFile, JSON.stringify({ id, ...change }));
    const until = Date.now() + (options.answerWaitMs ?? ANSWER_WAIT_MS);
    while (Date.now() < until) {
      const found = read();
      if (found?.answered === id) return { ...found.state, beside: true };
      await new Promise((resolve) => setTimeout(resolve, ANSWER_POLL_MS));
    }
    rmSync(askFile, { force: true });
    // i18n-exempt: wire text a person reads through the setting's problem line, as every start failure is
    return { ...state(), problem: "the command did not answer" };
  }

  return {
    state,
    set: (on: boolean) => ask({ on }),
    setReach: (reach: WebViewReachChoice) => ask({ reach }),
    setKeyless: (keyless: boolean) => ask({ keyless }),
  };
}
