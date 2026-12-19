import type { WindowRunResult } from "@shared/windowRun";
import { editorOver, latestPlacement, windowIde } from "../hats/hatAllocator";
import { hatsActive, hatsView, rescanHats, toggleHats } from "../hats/hatsState";
import { scanHatLines } from "../hats/hatTargets";
import { beginCommand, endCommand } from "../hats/windowEditor";
import type { CommandRunner } from "../hats/windowIde";
import { isWebViewPage } from "../webView/webViewPage";
import { cursorlessEngine, nameHats } from "./engineHost";

// i18n-exempt: the answers of a Talon command, read where Talon prints them
const WORDS = {
  off: "Cursorless is off: turn it on in Settings, Keyboard",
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

/** The window's text as the engine will read it: the overlay's own placement, measured again now. */
async function placeNow(): Promise<void> {
  const view = hatsView();
  if (hatsActive(view)) {
    // Hat mode freezes the hats a person is reading, so a spoken command names those.
    if (view.taking === null) rescanHats();
    const placement = latestPlacement();
    if (placement) {
      windowIde.setEditor(placement.editor);
      await nameHats(placement.hats.filter((hat) => hat.grapheme !== "[unk]"));
      return;
    }
  }
  // Hats hidden: scopes still work and a hat's name does not, as in VS Code.
  const scan = scanHatLines();
  try {
    const focused = document.activeElement?.getBoundingClientRect();
    editorOver(
      scan.lines,
      focused && focused.width > 0
        ? { x: focused.left + focused.width / 2, y: focused.top + focused.height / 2 }
        : { x: window.innerWidth / 2, y: window.innerHeight / 2 },
    );
  } finally {
    scan.release();
  }
  await nameHats([]);
}

/** One request of Talon's command client, run in this window. */
export async function runCommandServerRequest(
  commandId: string,
  args: readonly unknown[],
  runWindowCommand: CommandRunner,
): Promise<WindowRunResult> {
  windowIde.setCommandRunner(runWindowCommand);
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
        await placeNow();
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
