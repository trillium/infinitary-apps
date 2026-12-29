import { spawn } from "node:child_process";
import { basename, join } from "node:path";
import type { HostChildProcess } from "@core/host";
import { hostEnv } from "@core/hostEnv";
import { app, utilityProcess } from "electron";
import { leadingSwitches, workChildEntry, workChildWords } from "../workCommand";
import { stopsWithoutWaiting } from "./stopWithoutWaiting";

/**
 * Starts one of the main process's helpers - a built entry beside the main
 * entry, such as the process a file is set aside in - in a process of its
 * own that the core talks to by messages. Its output goes nowhere.
 *
 * Once Electron is ready, an Electron utility process. Before that
 * `utilityProcess.fork` throws, and on a Mac where nobody is logged in at
 * its screen Electron never becomes ready: a work run started there, as over
 * SSH, lives its whole life before it. Until then the helper runs in the
 * app's own program started again as `<app> work child <entry>`
 * (../workChild.ts), which runs the entry before Electron is ready too and
 * speaks over Node's own channel, the parent each entry reads when it has no
 * utility process's port. The packaged app's run-as-node fuse is off, so
 * that program is the whole app, started as this one was: with its Chromium
 * switches, and with Chromium's own files in a folder inside this run's.
 */
export function startHelperProcess(entryPath: string, serviceName: string): HostChildProcess {
  return app.isReady() ? utilityHelper(entryPath, serviceName) : appProgramHelper(entryPath);
}

function utilityHelper(entryPath: string, serviceName: string): HostChildProcess {
  const child = stopsWithoutWaiting(
    utilityProcess.fork(entryPath, [], { serviceName, stdio: "ignore" }),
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
}

function appProgramHelper(entryPath: string): HostChildProcess {
  const entry = workChildEntry(basename(entryPath, ".js"));
  if (!entry) throw new Error(`${basename(entryPath)} is not a helper the app's own program runs`);
  const child = spawn(
    process.execPath,
    [
      ...(app.isPackaged ? [] : [app.getAppPath()]),
      ...workChildWords({
        switches: leadingSwitches(process.argv, Boolean(process.defaultApp)),
        userDataDir: join(app.getPath("userData"), "child-processes"),
        entry,
      }),
    ],
    {
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      // Messages cross as a utility process's do, by structured clone.
      serialization: "advanced",
      env: hostEnv(),
      windowsHide: true,
    },
  );
  let exited = false;
  const exitListeners: ((code: number | null) => void)[] = [];
  const ended = (code: number | null) => {
    if (exited) return;
    exited = true;
    for (const listener of exitListeners) listener(code);
  };
  child.once("exit", (code) => ended(code));
  // A program that could not start emits 'error' and may never emit 'exit';
  // an 'error' nobody hears would end this process.
  child.on("error", () => ended(null));
  return {
    get pid() {
      return child.pid;
    },
    postMessage: (message) => {
      // One sent to a process that just ended is dropped, as a utility process's is.
      if (!exited && child.connected) child.send(message as never, () => {});
    },
    onMessage: (listener) => child.on("message", listener),
    onExit: (listener) => {
      exitListeners.push(listener);
    },
    kill: () => {
      if (!exited) child.kill();
    },
  };
}
