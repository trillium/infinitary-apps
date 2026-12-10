import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { bundleAxiProcess } from "../../../tests/helpers/axiProcessBundle";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { clientCopyAskedOfHome, clientCopyExport } from "../clientCopy/export";
import { answerCall, type CallingTask } from "../placed/placedCallbacks";
import { forkChildProcess } from "../sql/forkChildProcess";
import { CardStore } from "../storage/cardStore";
import { openInMemoryDatabase } from "../storage/db";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { ComputerBrowsers } from "./browsers";
import { clientCopyCommand, type TaskAsks } from "./toolCallbacks";

/**
 * docs/client-copy.md, "On a computer that runs work": the command a
 * crewmate on another computer runs reaches the home's page through every
 * seam the real call crosses: the task channel, the helper's grant, the
 * command's work request and the home's answer.
 */

vi.setConfig({ testTimeout: 30_000 });

let entry: string;
const opened: ComputerBrowsers[] = [];

beforeAll(async () => {
  entry = await bundleAxiProcess();
}, 60_000);

afterEach(() => {
  for (const browsers of opened.splice(0)) browsers.closeAll();
});

describe("the client copy command on a computer that runs work", () => {
  it("writes the home's page in the shell's folder, through the helper's grant and the task channel", async () => {
    const db = openInMemoryDatabase();
    const tasks = new TaskService({ db, strict: true });
    tasks.projects.ensureForRepo({ id: "portage", name: "Portage Forward" });
    seedTask(tasks, { id: "t1", title: "Booking form", repoId: "portage", status: "running" });
    const cards = new CardStore(db);
    cards.upsert({
      id: "c1",
      taskId: "t1",
      author: "crewmate",
      priority: 0,
      title: "Pick a layout",
      meta: "m",
      body: "<p>Two layouts</p>",
      actions: [{ id: "go", label: "Go ahead" }],
      status: "ready",
      createdAt: 1,
    });
    cards.resolve("c1", "go");
    const home = clientCopyExport({
      tasks,
      cards,
      paths: { crewmatesDir: scratchDir("client-copy-home-") } as never,
      style: () => "body{}",
    });

    // The computer's side: its asks reach the home's answer for the work request.
    const placed: CallingTask = {
      task: "t1",
      deviceId: "work-mac",
      ledger: { begin: () => undefined } as never,
      live: async () => ({ callbacks: { clientCopyPage: home } }) as never,
    };
    const asks: TaskAsks = {
      task: "t1",
      call: (channel, fields) =>
        answerCall({ host: () => undefined } as never, placed, channel, { task: "t1", ...fields }),
      withDeadline: (_channel, run, signal) => run(signal ?? new AbortController().signal),
      log: () => undefined,
    };

    const dir = scratchDir("client-copy-grant-");
    const browsers = await ComputerBrowsers.open({
      host: {
        open: async () => {
          throw new Error("No page opens here.");
        },
      },
      spawner: forkChildProcess(entry),
      binDir: resolve(__dirname, "../../../resources/axi-bin"),
      version: "9.9.9-test",
      keysDir: join(dir, "task-channel"),
      evidenceDir: (task) => join(dir, task, "evidence"),
      taskFolder: (task) => join(dir, task),
      heldTasks: () => ["t1"],
      tell: async () => undefined,
      ask: async () => undefined,
      log: () => undefined,
    });
    opened.push(browsers);
    const { shell } = browsers.grant("t1", {
      browser: false,
      clientCopy: clientCopyAskedOfHome(clientCopyCommand(asks)),
    });

    const folder = scratchDir("client-copy-shell-");
    const run = (args: string[]) =>
      new Promise<{ stdout: string; exitCode: number }>((done) => {
        execFile(
          "/bin/sh",
          ["-c", 'infinitary-client-copy-axi "$@"', "sh", ...args],
          {
            cwd: folder,
            env: {
              PATH: [...shell.path, process.env.PATH ?? ""].join(":"),
              HOME: process.env.HOME,
              ...shell.env,
            },
          },
          (error, stdout) =>
            done({ stdout, exitCode: error ? Number((error as { code?: number }).code ?? 1) : 0 }),
        );
      });

    const exported = await run(["export", "Portage Forward", "--out", "copy.html"]);
    expect(exported.stdout).toContain("copy.html");
    expect(exported.exitCode).toBe(0);
    expect(readFileSync(join(folder, "copy.html"), "utf8")).toContain("Booking form");
    const refused = await run(["export", "Scratch", "--out", "other.html"]);
    expect(refused.exitCode).toBe(1);
  });
});
