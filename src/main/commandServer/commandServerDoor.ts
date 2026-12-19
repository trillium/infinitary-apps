import type { WindowRunAnswer, WindowRunAsk } from "@shared/windowRun";
import type { WebContents } from "electron";
import { type CommandRequest, CommandServerIo, communicationDir } from "./commandServerIo";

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

/**
 * Answers one request of Talon's command client (docs/talon-door.md). The
 * window page runs the command, because only it knows what the window shows;
 * this side reads the request, hands it over and writes what came back.
 * `waitForFinish` and `returnCommandOutput` both wait for the page: a command
 * that finished is the only thing Talon can chain on.
 */
export async function serveCommandServerRequest(io: CommandServerIo, ask: Ask): Promise<void> {
  await io.prepareResponse();
  let request: CommandRequest;
  try {
    request = await io.readRequest();
  } catch (error) {
    await io.closeResponse();
    throw error;
  }
  const { uuid, commandId, args } = request;
  try {
    const answer = await ask({ kind: "command-server", commandId, args });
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

/**
 * Serves the command key in one main window: a press of it, from Talon or a
 * hand, reads the request file and answers it through the window's page.
 * The folder is made at the first press, so an app whose Cursorless switch
 * stays off never opens one that Talon could write in.
 */
export function followCommandServerKey(contents: WebContents, ask: Ask): void {
  let running = false;
  contents.on("before-input-event", (event, input) => {
    if (!isCommandServerKey(input)) return;
    event.preventDefault();
    // A second press while one is answered is Talon's retry of a request this one is answering.
    if (running) return;
    running = true;
    const io = new CommandServerIo(communicationDir());
    void io
      .initialize()
      .then(() => serveCommandServerRequest(io, ask))
      .catch((error: unknown) => {
        console.warn("command server", error instanceof Error ? error.message : error);
      })
      .finally(() => {
        running = false;
      });
  });
}
