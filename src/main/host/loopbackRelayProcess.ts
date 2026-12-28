import type { HostChildProcess, HostChildSpawner } from "@core/host";
import { utilityProcess } from "electron";
import { stopsWithoutWaiting } from "./stopWithoutWaiting";

/**
 * A task browser's loopback relay, as a utility process: it holds the
 * browser's connections to programs on this computer, such as a task's dev
 * server, so a command that ends every program with a socket on that
 * server's port ends the relay and never the app (docs/task-browser.md,
 * "Where a page may go"). The packaged app's run-as-node fuse is off,
 * so Node's own `fork` would start the whole app. The entry is the built
 * `loopbackRelayProcess` (src/core/browser/loopbackRelayProcess.ts). Its
 * output goes nowhere: it carries a page's bytes and logs none of them.
 */
export function createLoopbackRelaySpawner(entryPath: string): HostChildSpawner {
  return {
    spawn: (): HostChildProcess => {
      const child = stopsWithoutWaiting(
        utilityProcess.fork(entryPath, [], {
          // i18n-exempt: a process name the system lists, not the app's own words.
          serviceName: "Infinitary Loopback Relay",
          stdio: "ignore",
        }),
      );
      let exited = false;
      const exitListeners: ((code: number | null) => void)[] = [];
      child.once("exit", (code) => {
        exited = true;
        for (const listener of exitListeners) listener(code);
      });
      return {
        get pid() {
          return child.pid;
        },
        postMessage: (message) => {
          if (!exited) child.postMessage(message);
        },
        onMessage: (listener) => child.on("message", listener),
        onExit: (listener) => {
          exitListeners.push(listener);
        },
        kill: () => {
          if (!exited) child.kill();
        },
      };
    },
  };
}
