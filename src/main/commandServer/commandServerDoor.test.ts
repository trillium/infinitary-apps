import { EventEmitter } from "node:events";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WindowRunAnswer, WindowRunAsk } from "@shared/windowRun";
import type { WebContents } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  followCommandServerKey,
  isCommandServerKey,
  removeServedFolders,
  serveCommandServerRequest,
} from "./commandServerDoor";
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
      {
        kind: "command-server",
        commandId: "cursorless.command",
        args: REQUEST.args,
        prePhrase: null,
      },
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

  it("answers a request file older than 3 seconds with its uuid and the reason, and runs nothing", async () => {
    writeRequest(REQUEST, 3_500);
    let ran = false;
    const answer = (): Promise<WindowRunAnswer> => {
      ran = true;
      return Promise.resolve({ ran: true, message: "Done" });
    };
    await serveCommandServerRequest(new CommandServerIo(dir), answer);
    expect(ran).toBe(false);
    expect((await responseOf()).json).toEqual({
      uuid: REQUEST.uuid,
      error: "The request file is older than 3 seconds, so nothing ran",
      warnings: [],
    });
  });

  const PASTE = {
    ...REQUEST,
    args: [{ version: 7, action: { name: "pasteFromClipboard" }, usePrePhraseSnapshot: false }],
  };

  it("hands the window what Talon's phrase-start signal held, and the clipboard only for a paste", async () => {
    writeRequest(PASTE);
    mkdirSync(join(dir, "signals"));
    const signal = join(dir, "signals", "prePhrase");
    writeFileSync(signal, "");
    utimesSync(signal, new Date(1_700_000_000_000), new Date(1_700_000_000_000));
    const asked: WindowRunAsk[] = [];
    const answer = async (ask: WindowRunAsk): Promise<WindowRunAnswer> => {
      asked.push(ask);
      return { ran: true, message: "Done" };
    };
    await serveCommandServerRequest(new CommandServerIo(dir), answer, () => "copied words");
    expect(asked[0]).toMatchObject({ clipboard: "copied words", prePhrase: "1700000000000" });
    rmSync(join(dir, "response.json"));
    writeRequest(REQUEST);
    await serveCommandServerRequest(new CommandServerIo(dir), answer, () => "a copied password");
    expect(asked[1]).not.toHaveProperty("clipboard");
  });

  it("refuses a paste of a clipboard too long to carry, in words, and runs nothing", async () => {
    writeRequest(PASTE);
    let ran = false;
    await serveCommandServerRequest(
      new CommandServerIo(dir),
      async () => {
        ran = true;
        return { ran: true, message: "Done" };
      },
      () => "x".repeat(100_001),
    );
    expect(ran).toBe(false);
    expect(String((await responseOf()).json.error)).toContain("too many to paste");
  });

  it("does not write over a response Talon has not read yet", async () => {
    writeRequest(REQUEST);
    writeFileSync(join(dir, "response.json"), "earlier\n");
    await expect(
      serveCommandServerRequest(
        new CommandServerIo(dir),
        async () => ({ ran: true, message: "" }),
        () => "",
        100,
      ),
    ).rejects.toThrow();
    expect(await readFile(join(dir, "response.json"), "utf8")).toBe("earlier\n");
  });

  it("waits for Talon to read the earlier response, then answers", async () => {
    writeRequest(REQUEST);
    writeFileSync(join(dir, "response.json"), "earlier\n");
    setTimeout(() => unlinkSync(join(dir, "response.json")), 120);
    await serveCommandServerRequest(new CommandServerIo(dir), async () => ({
      ran: true,
      message: "Done",
    }));
    expect((await responseOf()).json.uuid).toBe(REQUEST.uuid);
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
    expect(statSync(fresh).mode & 0o777).toBe(0o700);
    for (const mode of [0o777, 0o770, 0o720]) {
      const shared = join(dir, `shared-${mode.toString(8)}`);
      await initializeCommunicationDir(shared);
      chmodSync(shared, mode);
      await expect(initializeCommunicationDir(shared)).rejects.toThrow("Refusing");
    }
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

describe("the key on a window", () => {
  const press = { type: "keyDown", key: "F17", shift: true, meta: true, control: false };

  function windowWith(switchOn: boolean, folder = join(dir, "server")) {
    const contents = new EventEmitter();
    let hear: (enabled: boolean) => void = () => {};
    return {
      folder,
      contents,
      turn: (enabled: boolean) => hear(enabled),
      follow: (ask: (ask: WindowRunAsk) => Promise<WindowRunAnswer>, read = async () => switchOn) =>
        followCommandServerKey(
          contents as unknown as WebContents,
          ask,
          {
            enabled: read,
            onChange: (listener) => {
              hear = listener;
              return () => {};
            },
          },
          () => "",
          folder,
          10,
        ),
      press: () => {
        const event = { preventDefault: vi.fn() };
        contents.emit("before-input-event", event, press);
        return event;
      },
    };
  }

  it("makes the folder as soon as the switch is on, before any press, since Talon's client stops without it", async () => {
    const window = windowWith(true);
    window.follow(async () => ({ ran: true, message: "Done" }));
    await vi.waitFor(() => expect(existsSync(window.folder)).toBe(true));
  });

  it("makes the folder once the app has started, though the switch could not be read when the window opened", async () => {
    const window = windowWith(true);
    let reads = 0;
    window.follow(
      async () => ({ ran: true, message: "Done" }),
      async () => {
        if (++reads < 3) throw new Error("Infinitary is still starting.");
        return true;
      },
    );
    await vi.waitFor(() => expect(existsSync(window.folder)).toBe(true));
    expect(reads).toBe(3);
  });

  it("makes no folder and takes no press while the switch is off, until it turns on", async () => {
    const window = windowWith(false);
    window.follow(async () => ({ ran: true, message: "Done" }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(existsSync(window.folder)).toBe(false);
    expect(window.press().preventDefault).not.toHaveBeenCalled();
    window.turn(true);
    await vi.waitFor(() => expect(existsSync(window.folder)).toBe(true));
  });

  // FORK-991: a quit app keeps nothing in the temp folder, where an e2e run's temp root found the folder left behind.
  it("takes away, as the app quits, the folder a window made, and leaves one no window of it served", async () => {
    const served = windowWith(true);
    served.follow(async () => ({ ran: true, message: "Done" }));
    await vi.waitFor(() => expect(existsSync(served.folder)).toBe(true));
    writeRequest(REQUEST);
    const other = windowWith(false, join(dir, "another-infinitary"));
    // Another Infinitary of this user made this one and answers in it.
    await initializeCommunicationDir(other.folder);
    let read = false;
    other.follow(
      async () => ({ ran: true, message: "Done" }),
      async () => {
        read = true;
        return false;
      },
    );
    await vi.waitFor(() => expect(read).toBe(true));
    removeServedFolders();
    expect(existsSync(served.folder)).toBe(false);
    expect(existsSync(other.folder)).toBe(true);
  });

  it("answers a command spoken while a slow one runs, after it, instead of dropping it", async () => {
    const window = windowWith(true);
    const seen: string[] = [];
    let release: () => void = () => {};
    const slow = new Promise<void>((resolve) => {
      release = resolve;
    });
    window.follow(async (ask) => {
      if (ask.kind !== "command-server") throw new Error("unexpected");
      seen.push(ask.commandId);
      if (ask.commandId === "first") await slow;
      return { ran: true, message: "Done" };
    });
    await vi.waitFor(() => expect(existsSync(window.folder)).toBe(true));
    const write = (commandId: string, uuid: string) => {
      const path = join(window.folder, "request.json");
      writeFileSync(path, JSON.stringify({ ...REQUEST, uuid, commandId }));
    };
    write("first", "uuid-first");
    expect(window.press().preventDefault).toHaveBeenCalled();
    await vi.waitFor(() => expect(seen).toEqual(["first"]));
    window.press();
    write("second", "uuid-second");
    release();
    // Talon deletes a response once it has read it.
    await vi.waitFor(() => expect(existsSync(join(window.folder, "response.json"))).toBe(true));
    unlinkSync(join(window.folder, "response.json"));
    await vi.waitFor(() => expect(seen).toEqual(["first", "second"]));
    await vi.waitFor(async () =>
      expect(JSON.parse(await readFile(join(window.folder, "response.json"), "utf8")).uuid).toBe(
        "uuid-second",
      ),
    );
  });
});
