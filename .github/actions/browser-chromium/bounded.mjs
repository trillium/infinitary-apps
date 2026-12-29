// Usage: node bounded.mjs <seconds> <program> [arguments]
// Runs the program as the leader of its own process group and, at the limit,
// signals the whole group. Killing only the program a wrapper started (pnpm,
// sudo) would leave the Playwright or apt process it spawned running, still
// holding Playwright's install lock or apt's lock.
import { spawn } from "node:child_process";

const [seconds, program, ...args] = process.argv.slice(2);
const child = spawn(program, args, { stdio: "inherit", detached: true });
let timedOut = false;
const signalGroup = (signal) => {
  try {
    process.kill(-child.pid, signal);
  } catch {
    // The group is already gone.
  }
};
const limit = setTimeout(() => {
  timedOut = true;
  console.error(`${program} ran past ${seconds} seconds; stopping it`);
  signalGroup("SIGTERM");
  setTimeout(() => signalGroup("SIGKILL"), 5000).unref();
}, Number(seconds) * 1000);
child.on("error", (error) => {
  console.error(error.message);
  process.exit(127);
});
child.on("close", (code) => {
  clearTimeout(limit);
  signalGroup("SIGKILL");
  process.exit(timedOut ? 124 : (code ?? 1));
});
