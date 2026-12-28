import { hostPlatform } from "../../core/platform";

/**
 * macOS suspends a program marked for the low-swap pause once swap runs out,
 * and an Electron main process arrives marked (flag 0x400). A suspended
 * program stays paused until it is relaunched by hand, and a paused `work run`
 * or `run` stops everything it serves. `proc_setpcontrol(PROC_SETPC_NONE)`
 * clears the mark for this process alone. Every `work ...` start calls it,
 * the `work child` helpers included: they start as the app's own program and
 * arrive marked like any Electron main, so a guard narrowed to `work run`
 * would leave them marked.
 */
const PROC_SETPC_NONE = 0;

/** Clears this process's low-swap pause mark on a Mac; any failure is logged and the start goes on. */
export async function optOutOfLowSwapPause(): Promise<void> {
  if (hostPlatform() !== "darwin") return;
  try {
    // Loaded here, not at the top, so a failed load is logged and never rejects the entry module.
    const { default: koffi } = await import("koffi");
    const setpcontrol = koffi
      .load("/usr/lib/libSystem.B.dylib")
      // i18n-exempt: a C declaration koffi binds, never shown to a person
      .func("int proc_setpcontrol(int control)");
    const result = setpcontrol(PROC_SETPC_NONE) as number;
    if (result !== 0) console.warn(`[low-swap] proc_setpcontrol returned ${result}`);
  } catch (error) {
    console.warn(`[low-swap] could not opt out of the low-swap pause: ${(error as Error).message}`);
  }
}
