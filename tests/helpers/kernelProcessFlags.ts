import koffi from "koffi";

const PROC_PIDTBSDINFO = 3;
const BSDINFO_SIZE = 136;

/** The kernel flag that marks a process for macOS's low-swap pause (SCR-2805). */
export const LOW_SWAP_MARK = 0x400;

/**
 * The kernel's flag word for a running process on a Mac: `pbi_flags` of
 * PROC_PIDTBSDINFO, the word the kernel log's "suspending ... due to swap
 * exhaustion" reads.
 */
export function kernelFlagsOf(pid: number): number {
  const pidinfo = koffi
    .load("/usr/lib/libSystem.B.dylib")
    .func("int proc_pidinfo(int pid, int flavor, uint64_t arg, void *buffer, int size)");
  const info = Buffer.alloc(BSDINFO_SIZE);
  const written = pidinfo(pid, PROC_PIDTBSDINFO, 0, info, BSDINFO_SIZE) as number;
  if (written !== BSDINFO_SIZE) throw new Error(`proc_pidinfo for ${pid} returned ${written}`);
  return info.readUInt32LE(0);
}
