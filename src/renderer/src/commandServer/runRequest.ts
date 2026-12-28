import { CONFIRM_DAILY_LOCK_COMMAND } from "@shared/dailyLock";
import * as m from "@shared/i18n/messages.generated";
import { PANE_SWAP_REQUEST } from "@shared/paneShapes";
import { CURSORLESS_OFF_WORDS, type WindowRunResult } from "@shared/windowRun";
import type { TokenHat } from "../cursorless/lib-common/index";
import { scopeHandlerCache } from "../cursorless/lib-engine/processTargets/modifiers/scopeHandlers/ScopeHandlerCache";
import { UNKNOWN } from "../cursorless/lib-engine/tokenGraphemeSplitter/tokenGraphemeSplitter";
import { cheatsheetView } from "../hats/cheatsheetState";
import { refusalOf } from "../hats/cursorlessSupport";
import {
  editorsOver,
  hatsCarriedToNow,
  hatsPastEdits,
  latestPlacement,
  placementAt,
  textsOf,
  windowIde,
} from "../hats/hatAllocator";
import {
  hatsActive,
  hatsView,
  releaseRescan,
  rescanHats,
  showHatNotice,
  toggleHats,
} from "../hats/hatsState";
import { scanHatLines } from "../hats/hatTargets";
import { paneOfRequest, paneSwapRefusal, runPaneSwap } from "../hats/paneSwapRun";
import type { RunWindowCommand } from "../hats/uiActionRun";
import {
  actionNameOf,
  BoxEditor,
  beginCommand,
  CURSOR_NAMED_ANOTHER_WAY,
  cursorNamedAnotherWay,
  editsOfCommand,
  endCommand,
} from "../hats/windowEditor";
import { isWebViewPage } from "../webView/webViewPage";
import { cursorlessEngine, loadCodeLanguages, nameHats, setPrePhraseVersion } from "./engineHost";

// i18n-exempt: Talon's own word for a command that ran
const DONE = "Done";

/** The window command the cheatsheet panel's one command runs (`src/panels/cursorless/manifest.json`). */
export const CHEATSHEET_COMMAND = "panel:cursorless/open";

/**
 * The commands of Talon's command client that Infinitary answers
 * (docs/talon-door.md): VS Code's own ids for Cursorless, so Talon's files
 * run unchanged, the daily lock's own (docs/daily-lock.md) and Infinitary's own `infinitary.swapPaneHats`.
 */
export const COMMAND_SERVER_COMMANDS = [
  "cursorless.command",
  "cursorless.toggleDecorations",
  "cursorless.recomputeDecorations",
  "cursorless.showCheatsheet",
  // Answered before the Cursorless engine loads (app/shellCommands.ts).
  CONFIRM_DAILY_LOCK_COMMAND,
  // Infinitary's own: Talon's file for pane shapes sends the shape said alone (docs/hats.md, "Pane shapes").
  PANE_SWAP_REQUEST,
] as const;

/** What the running request brings from outside the page. */
export type RequestContext = {
  /** What the clipboard held when the request began. */
  clipboard: string;
  /** The version of Talon's phrase-start signal, or null when its client sends none. */
  prePhrase: string | null;
};

/**
 * The phrase the engine holds hats for: Talon's signal, the placement drawn
 * when it began (null when hats were hidden) and the hats as its last command
 * left them. How many times the hats have been named is `versionsMade`; the
 * engine reads each as a new snapshot.
 */
let phraseHeld: {
  signal: string;
  placement: ReturnType<typeof latestPlacement>;
  /** The hats as the last command of the phrase left them, with the box texts they were carried to. */
  carried: { hats: readonly TokenHat[]; texts: ReadonlyMap<string, string> } | null;
} | null = null;
/** The version the engine saw last; it takes a new snapshot of the named hats when this changes. */
let versionSeen: string | null = null;
let versionsMade = 0;

function boxesNow(): BoxEditor[] {
  return windowIde.visibleTextEditors.filter((editor) => editor instanceof BoxEditor);
}

/** After a command, the hats follow each write the command made, so the next command starts from the text it left. */
function carryPastCommand(): void {
  const held = phraseHeld?.carried;
  if (!phraseHeld || !held) return;
  const boxes = boxesNow();
  phraseHeld.carried = {
    hats: hatsPastEdits(held.hats, editsOfCommand()),
    texts: textsOf(boxes),
  };
}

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
 * The window's text as the engine will read it. The hats a phrase's command
 * names are the ones the overlay had drawn when the phrase began: the last
 * placement drawn at or before Talon's phrase-start signal, carried over what
 * has been typed since, so a hat still names its own word. They are named
 * again for each command, as a new snapshot, because the text may have changed
 * since the last one. Any other command names the hats as they are now. Every
 * command reads the window's text measured again now.
 */
async function placeNow(wantsPhraseStart: boolean, signal: string | null): Promise<void> {
  const phrase = wantsPhraseStart && signal !== null;
  const view = hatsView();
  let hats: readonly TokenHat[] = [];
  if (phrase) {
    if (phraseHeld?.signal !== signal) {
      const placement = hatsActive(view) ? placementAt(Number(signal)) : null;
      if (hatsActive(view) && !placement) throw new Error(m.hatsAnswerNoHats());
      phraseHeld = { signal, placement, carried: null };
    }
    measureEditors();
    const { placement } = phraseHeld;
    const boxes = boxesNow();
    // Each command carries the hats over what changed since the one before it, never over the whole phrase at once.
    const from = phraseHeld.carried ?? placement;
    if (from) {
      hats = hatsCarriedToNow(from, boxes);
      phraseHeld.carried = { hats, texts: textsOf(boxes) };
    }
    // The engine keeps the hats it holds when it first sees a new version, so it sees it only after they are named.
    setPrePhraseVersion(versionSeen);
    await nameHats(hats.filter((hat) => hat.grapheme !== UNKNOWN));
    versionsMade += 1;
    versionSeen = `${signal}#${versionsMade}`;
    setPrePhraseVersion(versionSeen);
    return;
  }
  setPrePhraseVersion(versionSeen);
  if (hatsActive(view)) {
    // Hat mode freezes the hats a person is reading, so a spoken command names those.
    if (view.taking === null) await rescanHats();
    const placement = latestPlacement();
    if (placement) {
      windowIde.setEditors(placement.editors);
      await nameHats(placement.hats.filter((hat) => hat.grapheme !== UNKNOWN));
      return;
    }
  }
  // Hats hidden: scopes still work and a hat's name does not, as in VS Code.
  measureEditors();
  await nameHats([]);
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

/**
 * One request of Talon's command client, run in this window. A refusal is
 * said in the hat status line as well, so it is seen where the words were
 * spoken, not only where Talon prints them.
 */
export async function runCommandServerRequest(
  commandId: string,
  args: readonly unknown[],
  runWindowCommand: RunWindowCommand,
  context: RequestContext = { clipboard: "", prePhrase: null },
): Promise<WindowRunResult> {
  const result = await answerRequest(commandId, args, runWindowCommand, context);
  if (!result.ran) showHatNotice(result.message);
  return result;
}

async function answerRequest(
  commandId: string,
  args: readonly unknown[],
  runWindowCommand: RunWindowCommand,
  context: RequestContext = { clipboard: "", prePhrase: null },
): Promise<WindowRunResult> {
  windowIde.setCommandRunner(runWindowCommand);
  windowIde.setClipboard(context.clipboard);
  if (!hatsView().settings.enabled) return { ran: false, message: CURSORLESS_OFF_WORDS };
  if (isWebViewPage()) return { ran: false, message: m.hatsAnswerWebView() };
  switch (commandId) {
    case "cursorless.toggleDecorations": {
      const [show] = args;
      toggleHats(typeof show === "boolean" ? show : undefined);
      return { ran: true, message: DONE };
    }
    case "cursorless.showCheatsheet": {
      // Talon's "cursorless cheat sheet" asks the window to draw the page itself, so no browser tab opens.
      if (!cheatsheetView().settings.enabled)
        return { ran: false, message: m.hatsAnswerCheatsheetOff() };
      const answer = await runWindowCommand(CHEATSHEET_COMMAND);
      return answer.ran ? { ran: true, message: DONE } : answer;
    }
    case PANE_SWAP_REQUEST: {
      const pane = paneOfRequest(args[0]);
      if (!pane) return { ran: false, message: m.hatsAnswerNoPane({ shape: String(args[0]) }) };
      const refused = paneSwapRefusal(pane);
      if (refused) return { ran: false, message: refused };
      await runPaneSwap(pane);
      return { ran: true, message: DONE };
    }
    case "cursorless.recomputeDecorations":
      // It answers once the hats are drawn again, so a hat read after it is the one a command
      // names: hats rank from the cursor, and a move the last round did not see changes them.
      await rescanHats(false);
      return { ran: true, message: DONE };
    case "cursorless.command": {
      const action = actionNameOf(args[0]);
      // An action the support table says the window has no answer to is refused by name, before any text is read.
      const refused = refusalOf(action);
      if (refused) return { ran: false, message: refused };
      beginCommand(action);
      try {
        if (cursorNamedAnotherWay(args[0])) {
          throw new Error(CURSOR_NAMED_ANOTHER_WAY());
        }
        await placeNow(asksForPhraseStart(args), context.prePhrase);
        const engine = await cursorlessEngine();
        await loadCodeLanguages(engine);
        // The engine keeps the last pairs and items it found by a document's address and version. VS Code raises the
        // version with each change; the window measures new documents per command that start at the same version.
        scopeHandlerCache.clear();
        const value = await engine.commandApi.runCommandSafe(...args);
        return {
          ran: true,
          message: DONE,
          ...(value === undefined ? {} : { value: JSON.parse(JSON.stringify(value)) }),
        };
      } catch (error) {
        return {
          ran: false,
          message: String(error instanceof Error ? error.message : error).slice(0, 400),
        };
      } finally {
        endCommand();
        releaseRescan();
        carryPastCommand();
        windowIde.setClipboard("");
      }
    }
    default:
      return { ran: false, message: m.hatsAnswerUnknownCommand({ id: commandId }) };
  }
}
