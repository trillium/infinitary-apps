import { CURSORLESS_OFF_WORDS, type WindowRunResult } from "@shared/windowRun";
import { editorsOver, latestPlacement, placementAt, windowIde } from "../hats/hatAllocator";
import { hatsActive, hatsView, rescanHats, toggleHats } from "../hats/hatsState";
import { scanHatLines } from "../hats/hatTargets";
import { actionNameOf, beginCommand, endCommand } from "../hats/windowEditor";
import type { CommandRunner } from "../hats/windowIde";
import { isWebViewPage } from "../webView/webViewPage";
import { cursorlessEngine, nameHats, setPrePhraseVersion } from "./engineHost";

// i18n-exempt: the answers of a Talon command, read where Talon prints them
const WORDS = {
  off: CURSORLESS_OFF_WORDS,
  webView: "Cursorless does not run in a browser's page",
  unknown: (id: string) => `Infinitary does not answer ${id}`,
  done: "Done",
  noHats: "Infinitary had drawn no hats when you began speaking; say it again",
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

/** The window's editors as they are now, over lines with no hats, which a command that names no hat reads. */
function measureEditors(): void {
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
}

/**
 * The window's text as the engine will read it. The hats a command names are
 * the ones the overlay had drawn when the phrase began: the last placement
 * drawn at or before Talon's phrase-start signal, named to the engine by the
 * phrase's first command and kept by it for the rest of the phrase. Any other
 * command names the hats as they are now. Every command reads the window's
 * text measured again now, so words dictated a moment ago are there.
 */
async function placeNow(wantsPhraseStart: boolean, signal: string | null): Promise<void> {
  const phrase = wantsPhraseStart && signal !== null;
  // The engine keeps the hats it holds when it first sees a new signal, so it sees it only after they are named.
  setPrePhraseVersion(phraseNamed);
  if (phrase && signal === phraseNamed) {
    measureEditors();
    return;
  }
  const view = hatsView();
  if (hatsActive(view)) {
    let placement: ReturnType<typeof latestPlacement>;
    if (phrase) {
      placement = placementAt(Number(signal));
      if (!placement) throw new Error(WORDS.noHats);
      measureEditors();
      windowIde.setNamedEditors(placement.editors);
    } else {
      // Hat mode freezes the hats a person is reading, so a spoken command names those.
      if (view.taking === null) rescanHats();
      placement = latestPlacement();
      windowIde.setNamedEditors(null);
      if (placement) windowIde.setEditors(placement.editors);
    }
    if (placement) {
      await nameHats(placement.hats.filter((hat) => hat.grapheme !== "[unk]"));
      if (phrase) {
        phraseNamed = signal;
        setPrePhraseVersion(signal);
      }
      return;
    }
  }
  // Hats hidden: scopes still work and a hat's name does not, as in VS Code.
  measureEditors();
  windowIde.setNamedEditors(null);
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
      beginCommand(actionNameOf(args[0]));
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
        windowIde.setClipboard("");
      }
    }
    default:
      return { ran: false, message: WORDS.unknown(commandId) };
  }
}
