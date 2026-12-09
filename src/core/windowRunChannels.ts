import { windowCommandsSchema, windowRunRefusal, windowRunResultSchema } from "@shared/windowRun";
import { LOCAL_CLIENT } from "./connection/connection";
import type { ViewWindows } from "./viewWindows";

/** The window on this computer, which `inf:window:run` asks as a window ask. */
// i18n-exempt: names the window in an error a terminal command prints
const THIS_WINDOW = { deviceId: LOCAL_CLIENT, name: "this computer" };

/**
 * This computer's window runs or lists a window command from outside
 * (docs/keyboard.md, "From outside the window"). The refusal that needs
 * only the catalog is said before the window is asked.
 */
export function windowRunChannels(viewWindows: ViewWindows) {
  return {
    "inf:window:run": async (command: string, front?: boolean) => {
      const refusal = windowRunRefusal(command);
      if (refusal) return { ran: false, message: refusal };
      const asked = front === true ? [command, true] : [command];
      return windowRunResultSchema.parse(
        (await viewWindows.ask(THIS_WINDOW, "inf:window:run", asked)).result,
      );
    },
    "inf:window:commands": async () =>
      windowCommandsSchema.parse(
        (await viewWindows.ask(THIS_WINDOW, "inf:window:commands", [])).result,
      ),
  };
}
