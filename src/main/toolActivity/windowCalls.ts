import { sendDoorCallsHome } from "@core/toolActivity/sendHome";
import type { ViewBackend } from "../view/viewBackend";

/**
 * The window's own door, its commands sent to the tool-call feed of the first
 * mate the window shows while it is open (docs/tool-activity.md, "Calls on
 * other computers"). The view is read at each send, since the window may
 * switch to another first mate while the door stays open.
 */
export function sendingDoorCalls(
  door: { close(): void },
  shown: () => Pick<ViewBackend, "sendToolActivity"> | undefined,
): { close(): void } {
  const stop = sendDoorCallsHome(async (calls) => shown()?.sendToolActivity(calls));
  return {
    close: () => {
      stop();
      door.close();
    },
  };
}
