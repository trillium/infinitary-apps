import { app } from "electron";
import koffi from "koffi";
import { optOutOfLowSwapPause } from "../../src/main/host/lowSwapPause";

/**
 * A stand-in app for src/main/host/lowSwapPause.integration.test.ts, run as
 * Electron's main process. It calls the opt-out when `TEST_OPT_OUT` is "1",
 * then prints this process's kernel flags (`pbi_flags` of PROC_PIDTBSDINFO,
 * the word the kernel log's "suspending ... due to swap exhaustion" marks).
 */
const PROC_PIDTBSDINFO = 3;
const BSDINFO_SIZE = 136;

if (process.env.TEST_OPT_OUT === "1") optOutOfLowSwapPause();
const pidinfo = koffi
  .load("/usr/lib/libSystem.B.dylib")
  .func("int proc_pidinfo(int pid, int flavor, uint64_t arg, void *buffer, int size)");
const info = Buffer.alloc(BSDINFO_SIZE);
pidinfo(process.pid, PROC_PIDTBSDINFO, 0, info, BSDINFO_SIZE);
process.stdout.write(`${JSON.stringify({ flags: info.readUInt32LE(0) })}\n`, () => app.exit(0));
