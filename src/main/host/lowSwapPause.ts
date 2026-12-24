import koffi from "koffi";
import { hostPlatform } from "../../core/platform";

/**
 * macOS suspends a program marked for the low-swap pause once swap runs out,
 * and an Electron main process arrives marked (flag 0x400). A suspended work
 * run or first mate run stops everything it serves until swap frees up.
 * `proc_setpcontrol(PROC_SETPC_NONE)` clears the mark for this process alone;
 * child programs are never marked, so they need no call.
 */
const PROC_SETPC_NONE = 0;

/** Clears this process's low-swap pause mark on a Mac; any failure is logged and the start goes on. */
export function optOutOfLowSwapPause(
  platform: NodeJS.Platform = hostPlatform(),
  warn: (message: string) => void = console.warn,
): void {
  if (platform !== "darwin") return;
  try {
    const setpcontrol = koffi
      .load("/usr/lib/libSystem.B.dylib")
      // i18n-exempt: a C declaration koffi binds, never shown to a person
      .func("int proc_setpcontrol(int control)");
    const result = setpcontrol(PROC_SETPC_NONE) as number;
    if (result !== 0) warn(`[low-swap] proc_setpcontrol returned ${result}`);
  } catch (error) {
    warn(`[low-swap] could not opt out of the low-swap pause: ${(error as Error).message}`);
  }
}
