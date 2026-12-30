import { app } from "electron";
import { hostPlatform } from "../../core/platform";
import { withdrawPausePermission } from "./macPauseMark";

/**
 * macOS suspends a program marked for the low-swap pause once swap runs out,
 * and an Electron main process arrives marked (flag 0x400). A suspended
 * program stays paused until it is relaunched by hand.
 *
 * Upstream withdraws the mark for `run` and `work run` once Electron is ready
 * and logs what it read before and after (./macPauseMark.ts), so clearing it
 * earlier in those two makes its log line untrue. This covers the `work`
 * starts that call never reaches:
 * - `work run` where Electron never becomes ready, as on a Mac nobody is
 *   logged in to, which serves its home all the same (./helperProcess.ts);
 * - every other `work` start, the `work child` helpers and the far end of a
 *   home's SSH connection (`work connect`) among them.
 * `run` needs neither: it starts its core only once Electron is ready.
 */
const PROC_SETPC_NONE = 0;

/**
 * How long a `work run` has to become ready before it counts as one that
 * never will. A start slower than this only logs a second `[pause]` line.
 */
const READY_WITHIN_MS = 10_000;

/** Keeps macOS from pausing this `work <command>` process; any failure is logged and the start goes on. */
export async function optOutOfLowSwapPause(command: string | undefined): Promise<void> {
  if (hostPlatform() !== "darwin") return;
  if (command === "run") {
    setTimeout(() => {
      if (!app.isReady()) void withdrawPausePermission().then((line) => console.info(line));
    }, READY_WITHIN_MS).unref();
    return;
  }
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
