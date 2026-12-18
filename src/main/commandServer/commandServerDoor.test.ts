import { existsSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WindowRunAnswer, WindowRunAsk } from "@shared/windowRun";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isCommandServerKey, serveCommandServerRequest } from "./commandServerDoor";
import { CommandServerIo, communicationDir, initializeCommunicationDir } from "./commandServerIo";

/**
 * Intent (FORK-25, approved part talon-door): Infinitary answers Talon's
 * command client through the command server's files, as VS Code's command
 * server does: a request file, a 3-second age limit, and a one-line response
 * ending in a newline.
 */

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "infinitary-command-server-test-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function writeRequest(request: object, ageMs = 0): void {
  const path = join(dir, "request.json");
  writeFileSync(path, JSON.stringify(request));
  const when = new Date(Date.now() - ageMs);
  utimesSync(path, when, when);
}

const REQUEST = {
  uuid: "5d1c0f06-0000-4000-8000-000000000001",
  commandId: "cursorless.command",
  args: [{ version: 7, action: { name: "setSelection" } }],
  returnCommandOutput: false,
  waitForFinish: true,
};

async function responseOf(): Promise<{ text: string; json: Record<string, unknown> }> {
  const text = await readFile(join(dir, "response.json"), "utf8");
  return { text, json: JSON.parse(text) };
}

describe("the request file", () => {
  it("runs a request and writes one line with a trailing newline, naming the request's uuid", async () => {
    writeRequest(REQUEST);
    const asked: WindowRunAsk[] = [];
    await serveCommandServerRequest(new CommandServerIo(dir), async (ask) => {
      asked.push(ask);
      return { ran: true, message: "Done" };
    });
    const { text, json } = await responseOf();
    expect(asked).toEqual([
      { kind: "command-server", commandId: "cursorless.command", args: REQUEST.args },
    ]);
    expect(text.endsWith("\n")).toBe(true);
    expect(text.trim().split("\n")).toHaveLength(1);
    expect(json).toEqual({ uuid: REQUEST.uuid, error: null, returnValue: null, warnings: [] });
  });

  it("returns the command's value only when the request asks for output", async () => {
    writeRequest({ ...REQUEST, returnCommandOutput: true });
    await serveCommandServerRequest(new CommandServerIo(dir), async () => ({
      ran: true,
      message: "Done",
      value: { text: "beta" },
    }));
    expect((await responseOf()).json.returnValue).toEqual({ text: "beta" });
  });

  it("answers a command the window refused with its words as the error", async () => {
    writeRequest(REQUEST);
    await serveCommandServerRequest(new CommandServerIo(dir), async () => ({
      ran: false,
      message: "That text is read-only; only the message boxes can be edited",
    }));
    expect((await responseOf()).json).toEqual({
      uuid: REQUEST.uuid,
      error: "That text is read-only; only the message boxes can be edited",
      warnings: [],
    });
  });

  it("answers an ask the window never answered with the failure's words", async () => {
    writeRequest(REQUEST);
    await serveCommandServerRequest(new CommandServerIo(dir), async () => {
      throw new Error("The window did not answer");
    });
    expect((await responseOf()).json.error).toBe("The window did not answer");
  });

  it("refuses a request file older than 3 seconds and runs nothing", async () => {
    writeRequest(REQUEST, 3_500);
    let ran = false;
    const answer = (): Promise<WindowRunAnswer> => {
      ran = true;
      return Promise.resolve({ ran: true, message: "Done" });
    };
    await expect(serveCommandServerRequest(new CommandServerIo(dir), answer)).rejects.toThrow(
      "older than 3 seconds",
    );
    expect(ran).toBe(false);
    // The lock is released, and no response is left for Talon to mistake.
    expect(await readFile(join(dir, "response.json"), "utf8")).toBe("");
  });

  it("does not write over a response Talon has not read yet", async () => {
    writeRequest(REQUEST);
    writeFileSync(join(dir, "response.json"), "earlier\n");
    await expect(
      serveCommandServerRequest(new CommandServerIo(dir), async () => ({ ran: true, message: "" })),
    ).rejects.toThrow();
    expect(await readFile(join(dir, "response.json"), "utf8")).toBe("earlier\n");
  });
});

describe("the folder", () => {
  it("is named by the app, the user id and the temp folder Python finds", () => {
    expect(communicationDir({ TMPDIR: "/var/folders/xy/T" }, "infinitary-command-server")).toMatch(
      /^\/var\/folders\/xy\/T\/infinitary-command-server(-\d+)?$/,
    );
    expect(communicationDir({ TEMP: "/tmp/a", TMPDIR: "" })).toMatch(
      /^\/tmp\/a\/infinitary-command-server/,
    );
  });

  it("is made for this user alone and refused when other users could write in it", async () => {
    const fresh = join(dir, "fresh");
    await initializeCommunicationDir(fresh);
    expect(existsSync(fresh)).toBe(true);
    const shared = join(dir, "shared");
    await initializeCommunicationDir(shared);
    const { chmodSync } = await import("node:fs");
    chmodSync(shared, 0o777);
    await expect(initializeCommunicationDir(shared)).rejects.toThrow("Refusing");
  });
});

describe("the key", () => {
  const press = { type: "keyDown", key: "F17", shift: true, meta: true, control: false };

  it("is F17 with Shift and Command or Control", () => {
    expect(isCommandServerKey(press)).toBe(true);
    expect(isCommandServerKey({ ...press, meta: false, control: true })).toBe(true);
  });

  it("is not F17 alone, another key, or a release", () => {
    expect(isCommandServerKey({ ...press, shift: false })).toBe(false);
    expect(isCommandServerKey({ ...press, meta: false })).toBe(false);
    expect(isCommandServerKey({ ...press, key: "F16" })).toBe(false);
    expect(isCommandServerKey({ ...press, type: "keyUp" })).toBe(false);
  });
});
