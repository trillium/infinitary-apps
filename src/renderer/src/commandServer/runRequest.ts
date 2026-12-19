import { CURSORLESS_OFF_WORDS, type WindowRunResult } from "@shared/windowRun";
import { editorsOver, latestPlacement, windowIde } from "../hats/hatAllocator";
import { hatsActive, hatsView, rescanHats, toggleHats } from "../hats/hatsState";
import { scanHatLines } from "../hats/hatTargets";
import { beginCommand, endCommand } from "../hats/windowEditor";
import type { CommandRunner } from "../hats/windowIde";
import { isWebViewPage } from "../webView/webViewPage";
import { cursorlessEngine, nameHats, setPrePhraseVersion } from "./engineHost";

// i18n-exempt: the answers of a Talon command, read where Talon prints them
const WORDS = {
  off: CURSORLESS_OFF_WORDS,
  webView: "Cursorless does not run in a browser's page",
  unknown: (id: string) => `Infinitary does not answer ${id}`,
  done: "Done",
};

/**
 * The commands of Talon's command client that Infinitary answers
 * (docs/talon-door.md): VS Code's own ids for Cursorless, so Talon's files
 * run unchanged.
 */
export const COMMAND_SERVER_COMMANDS = [
  "cursorless.command",
  "cursorless.toggleDecorations",
  "cursorless.recomputeDecorations",
] as const;

/** What the running request brings from outside the page. */
export type RequestContext = {
  /** What the clipboard held when the request began. */
  clipboard: string;
  /** The version of Talon's phrase-start signal, or null when its client sends none. */
  prePhrase: string | null;
};

/** The phrase-start signal whose hats the engine already holds. */
let phraseNamed: string | null = null;

/**
 * The window's text as the engine will read it. A command that asks for the
 * phrase-start hats reads what the overlay drew when the phrase began, never
 * what the window shows by the time the person has finished speaking: the
 * phrase's first command names those hats to the engine, which keeps them for
 * the rest of the phrase. Any other command reads the window measured again now.
 */
async function placeNow(wantsPhraseStart: boolean, signal: string | null): Promise<void> {
  const phrase = wantsPhraseStart && signal !== null;
  // The engine keeps the hats it holds when it first sees a new signal, so it sees it only after they are named.
  setPrePhraseVersion(phraseNamed);
  if (phrase && signal === phraseNamed) return;
  const view = hatsView();
  if (hatsActive(view)) {
    // Hat mode freezes the hats a person is reading, so a spoken command names those.
    if (view.taking === null && !phrase) rescanHats();
    const placement = latestPlacement();
    if (placement) {
      windowIde.setEditors(placement.editors);
      await nameHats(placement.hats.filter((hat) => hat.grapheme !== "[unk]"));
      if (phrase) {
        phraseNamed = signal;
        setPrePhraseVersion(signal);
      }
      return;
    }
  }
  // Hats hidden: scopes still work and a hat's name does not, as in VS Code.
  const scan = scanHatLines();
  try {
    const focused = document.activeElement?.getBoundingClientRect();
    editorsOver(
      scan.lines,
      focused && focused.width > 0
        ? { x: focused.left + focused.width / 2, y: focused.top + focused.height / 2 }
        : { x: window.innerWidth / 2, y: window.innerHeight / 2 },
    );
  } finally {
    scan.release();
  }
  await nameHats([]);
  if (phrase) {
    phraseNamed = signal;
    setPrePhraseVersion(signal);
  }
}

/** Whether the command's first argument asks for the hats of the phrase's start. */
function asksForPhraseStart(args: readonly unknown[]): boolean {
  const [command] = args;
  return (
    typeof command === "object" &&
    command !== null &&
    (command as { usePrePhraseSnapshot?: unknown }).usePrePhraseSnapshot === true
  );
}

/** One request of Talon's command client, run in this window. */
export async function runCommandServerRequest(
  commandId: string,
  args: readonly unknown[],
  runWindowCommand: CommandRunner,
  context: RequestContext = { clipboard: "", prePhrase: null },
): Promise<WindowRunResult> {
  windowIde.setCommandRunner(runWindowCommand);
  windowIde.setClipboard(context.clipboard);
  if (!hatsView().settings.enabled) return { ran: false, message: WORDS.off };
  if (isWebViewPage()) return { ran: false, message: WORDS.webView };
  switch (commandId) {
    case "cursorless.toggleDecorations": {
      const [show] = args;
      toggleHats(typeof show === "boolean" ? show : undefined);
      return { ran: true, message: WORDS.done };
    }
    case "cursorless.recomputeDecorations":
      rescanHats();
      return { ran: true, message: WORDS.done };
    case "cursorless.command": {
      beginCommand();
      try {
        await placeNow(asksForPhraseStart(args), context.prePhrase);
        const engine = await cursorlessEngine();
        const value = await engine.commandApi.runCommandSafe(...args);
        return {
          ran: true,
          message: WORDS.done,
          ...(value === undefined ? {} : { value: JSON.parse(JSON.stringify(value)) }),
        };
      } catch (error) {
        return {
          ran: false,
          message: String(error instanceof Error ? error.message : error).slice(0, 400),
        };
      } finally {
        endCommand();
      }
    }
    default:
      return { ran: false, message: WORDS.unknown(commandId) };
  }
}
