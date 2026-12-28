import { sendDoorCallsHome } from "@core/toolActivity/sendHome";
import type { ViewBackend } from "../view/viewBackend";

/**
 * The window's own door, its commands sent to the tool-call feed of the first
 * mate the window shows while it is open (docs/tool-activity.md, "Calls on
 * other computers"). The door closes before every switch away from that view
 * (`Shell.switchTo`), so it sends only to the view it opened for.
 */
export function sendingDoorCalls(
  door: { close(): void },
  view: Pick<ViewBackend, "sendToolActivity">,
): { close(): void } {
  const stop = sendDoorCallsHome((call) => view.sendToolActivity(call));
  return {
    close: () => {
      stop();
      door.close();
    },
  };
}
