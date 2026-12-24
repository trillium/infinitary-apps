import type { WindowRunAnswer, WindowRunAsk } from "@shared/windowRun";
import type { WebContents } from "electron";
import {
  type CommandRequest,
  CommandServerIo,
  communicationDir,
  RequestRefused,
} from "./commandServerIo";
import { TalonStateFile } from "./talonState";

/**
 * The key Talon's command client presses after it writes a request: F17 with
 * Shift and the platform's command key (Command on a Mac, Control elsewhere).
 */
export function isCommandServerKey(input: {
  type: string;
  key: string;
  shift: boolean;
  meta: boolean;
  control: boolean;
}): boolean {
  return (
    input.type === "keyDown" && input.key === "F17" && input.shift && (input.meta || input.control)
  );
}

type Ask = (ask: WindowRunAsk) => Promise<WindowRunAnswer>;

/** Talon deletes a response after it reads one; a second request waits this long for that. */
export const RESPONSE_FREE_WAIT_MS = 2_000;
/** How often a window asks again for the Cursorless switch while the app is still starting, and for how long. */
const SWITCH_RETRY_MS = 500;
const SWITCH_RETRIES = 120;
const RESPONSE_FREE_STEP_MS = 50;

async function takeResponse(io: CommandServerIo, waitMs: number): Promise<void> {
  for (let waited = 0; ; waited += RESPONSE_FREE_STEP_MS) {
    try {
      await io.prepareResponse();
      return;
    } catch (error) {
      const taken = (error as NodeJS.ErrnoException).code === "EEXIST";
      if (!taken || waited >= waitMs) throw error;
      await new Promise((resolve) => setTimeout(resolve, RESPONSE_FREE_STEP_MS));
    }
  }
}

/** The longest clipboard a paste carries to the page; a longer one is refused, never cut. */
const CLIPBOARD_MAX_CHARS = 100_000;
// i18n-exempt: the answer of a Talon command, read where Talon prints it
const CLIPBOARD_TOO_LONG = `The clipboard holds more than ${CLIPBOARD_MAX_CHARS} characters, too many to paste`;

/** Whether a Cursorless command's action is a paste from the clipboard. */
function pastesFromClipboard(commandId: string, args: readonly unknown[]): boolean {
  if (commandId !== "cursorless.command") return false;
  const action = (args[0] as { action?: unknown } | undefined)?.action;
  const name = typeof action === "string" ? action : (action as { name?: unknown } | null)?.name;
  return name === "pasteFromClipboard";
}

/**
 * Answers one request of Talon's command client (docs/talon-door.md). The
 * window page runs the command, because only it knows what the window shows;
 * this side reads the request, hands it over and writes what came back.
 * `waitForFinish` and `returnCommandOutput` both wait for the page: a command
 * that finished is the only thing Talon can chain on.
 */
export async function serveCommandServerRequest(
  io: CommandServerIo,
  ask: Ask,
  readClipboard: () => string = () => "",
  responseWaitMs: number = RESPONSE_FREE_WAIT_MS,
): Promise<void> {
  await takeResponse(io, responseWaitMs);
  let request: CommandRequest;
  try {
    request = await io.readRequest();
  } catch (error) {
    // A request that said its uuid is answered in words; one that did not leaves Talon only its timeout.
    if (error instanceof RequestRefused && error.uuid !== null)
      await io.writeResponse({ uuid: error.uuid, error: error.message, warnings: [] });
    await io.closeResponse();
    if (!(error instanceof RequestRefused)) throw error;
    return;
  }
  const { uuid, commandId, args } = request;
  try {
    // Only a paste reads the clipboard, so a copied secret is never sent to the page for any other command.
    const pasted = pastesFromClipboard(commandId, args);
    const clipboard = pasted ? readClipboard() : undefined;
    if (clipboard !== undefined && clipboard.length > CLIPBOARD_MAX_CHARS) {
      await io.writeResponse({ uuid, error: CLIPBOARD_TOO_LONG, warnings: [] });
      await io.closeResponse();
      return;
    }
    const answer = await ask({
      kind: "command-server",
      commandId,
      args,
      ...(clipboard === undefined ? {} : { clipboard }),
      prePhrase: await io.prePhraseVersion(),
    });
    if (!("ran" in answer)) throw new Error("The window answered with a list of commands"); // i18n-exempt: written for Talon's log
    await io.writeResponse(
      answer.ran
        ? {
            uuid,
            error: null,
            returnValue: request.returnCommandOutput ? (answer.value ?? null) : null,
            warnings: answer.warnings ?? [],
          }
        : { uuid, error: answer.message, warnings: answer.warnings ?? [] },
    );
  } catch (error) {
    await io.writeResponse({
      uuid,
      error: error instanceof Error ? error.message : String(error),
      warnings: [],
    });
  }
  await io.closeResponse();
}

/** What the door reads of its switches: whether either is on now, and a way to hear that change. */
export type CommandServerSwitch = {
  enabled: () => Promise<boolean>;
  onChange: (listener: (enabled: boolean) => void) => () => void;
};

/**
 * Serves the command key in one main window: a press of it, from Talon or a
 * hand, reads the request file and answers it through the window's page.
 * The folder exists while the door's switch is on (`talonDoorSwitch`), since
 * Talon's client stops when it is missing, before it writes a request or
 * presses the key; with it off no folder is made and the key is left to the
 * page, so no engine loads and nothing answers.
 */
export function followCommandServerKey(
  contents: WebContents,
  ask: Ask,
  cursorless: CommandServerSwitch,
  readClipboard: () => string = () => "",
  dir: string = communicationDir(),
  retryMs: number = SWITCH_RETRY_MS,
): void {
  let on = false;
  const state = new TalonStateFile(contents, dir);
  const open = () =>
    new CommandServerIo(dir).initialize().catch((error: unknown) => {
      console.warn("command server", error instanceof Error ? error.message : error);
    });
  const follow = (enabled: boolean) => {
    on = enabled;
    if (enabled) void open();
    state.setOn(enabled);
  };
  // A window opens before the app has finished starting, when the switch cannot be read yet.
  let retry: ReturnType<typeof setTimeout> | undefined;
  const learn = (triesLeft: number) => {
    cursorless.enabled().then(follow, () => {
      if (triesLeft > 0) retry = setTimeout(() => learn(triesLeft - 1), retryMs);
    });
  };
  learn(SWITCH_RETRIES);
  const stopHearing = cursorless.onChange(follow);
  contents.once("destroyed", () => {
    stopHearing();
    clearTimeout(retry);
    state.close();
  });
  // Each press is answered in turn, so a command spoken while a slow one runs is not lost.
  let line: Promise<void> = Promise.resolve();
  contents.on("before-input-event", (event, input) => {
    if (!on || !isCommandServerKey(input)) return;
    event.preventDefault();
    line = line.then(async () => {
      try {
        const io = new CommandServerIo(dir);
        await io.initialize();
        await serveCommandServerRequest(io, ask, readClipboard);
      } catch (error) {
        console.warn("command server", error instanceof Error ? error.message : error);
      }
    });
  });
}
