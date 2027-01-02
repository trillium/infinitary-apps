import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cardMediaContent } from "../connector/fork_mediaContent";
import { PicturedAnswer } from "../connector/screenshotTool";
import type { BoundTool } from "../session/tools";
import {
  ARGS_SHOWN,
  FIRST_MATE_CALLER,
  newestToolActivity,
  PERSON_CALLER,
  RETURNED_SHOWN,
  recentToolActivity,
  setToolActivity,
  startToolActivity,
  watchCommand,
  watchConnectorCall,
  watchTools,
} from "./toolActivity";

/**
 * The feed the captain's display reads (FORK-1031, the captain's words: "show
 * the command that was ran and the data that was returned"), on by default
 * (direction d-3c69tv: a fork feature ships its setting on).
 */

function tool(name: string, run: BoundTool["run"]): BoundTool {
  return { name, label: name, description: name, parameters: {} as BoundTool["parameters"], run };
}

beforeEach(() => setToolActivity(true));
afterEach(() => setToolActivity(false));

describe("the tool call feed", () => {
  it("shows a tool call's name, arguments and what it returned, and answers as the tool did", async () => {
    const [watched] = watchTools(
      [tool("note_progress", async () => ({ text: "Noted on your task's timeline." }))],
      FIRST_MATE_CALLER,
    );
    const answer = await watched.run({ text: "Core feed written" });
    expect(answer).toEqual({ text: "Noted on your task's timeline." });
    expect(recentToolActivity()).toMatchObject([
      {
        seq: 1,
        kind: "tool",
        tool: "note_progress",
        ran: "note_progress(text)",
        caller: FIRST_MATE_CALLER,
        outcome: "ok",
        args: '{"text":"Core feed written"}',
        returned: "Noted on your task's timeline.",
        returnedOmitted: 0,
      },
    ]);
  });

  it("shows a failed call as an error and passes the same error on", async () => {
    const refusal = new Error("No task FORK-9999.");
    const [watched] = watchTools(
      [
        tool("tasks", async () => {
          throw refusal;
        }),
      ],
      FIRST_MATE_CALLER,
    );
    await expect(watched.run({ key: "FORK-9999" })).rejects.toBe(refusal);
    expect(recentToolActivity()).toMatchObject([
      { tool: "tasks", outcome: "error", returned: "No task FORK-9999." },
    ]);
  });

  it("names a crewmate's calls by its task's key", async () => {
    const stop = startToolActivity({
      settings: { getToolActivity: () => true },
      tasks: { get: (id) => (id === "467cd2e9" ? { key: "FORK-1031" } : undefined) },
    });
    try {
      const [watched] = watchTools([tool("report", async () => ({ text: "Reported." }))], {
        task: "467cd2e9",
      });
      await watched.run({ text: "Done" });
      expect(recentToolActivity().at(-1)?.caller).toBe("FORK-1031");
    } finally {
      stop();
    }
  });

  it("hides keys and tokens in what ran and what came back", async () => {
    const token = "ghp_R4nd0mT0kenValue1234567890abcdEFGH";
    const [watched] = watchTools(
      [tool("github_write", async () => ({ text: `Pushed with ${token}.` }))],
      FIRST_MATE_CALLER,
    );
    await watched.run({ path: "/repos/o/r/issues", token, body: `auth ${token}` });
    const [event] = recentToolActivity();
    expect(JSON.stringify(event)).not.toContain(token);
    expect(JSON.parse(event?.args ?? "")).toEqual({
      path: "/repos/o/r/issues",
      token: "[redacted credential]",
      body: "auth [redacted token]",
    });
    expect(event?.returned).toBe("Pushed with [redacted token].");
  });

  it("keeps at most RETURNED_SHOWN characters of what came back and says how many it cut", async () => {
    const long = "line of a long log\n".repeat(400);
    const [watched] = watchTools(
      [tool("read_more", async () => ({ text: long }))],
      FIRST_MATE_CALLER,
    );
    await watched.run({ answer: "a1", offset: 1 });
    const [event] = recentToolActivity();
    expect(event?.returned).toBe(long.slice(0, RETURNED_SHOWN));
    expect(event?.returnedOmitted).toBe(long.length - RETURNED_SHOWN);
  });

  it("keeps nothing while off, and counts from 1 again once it is on", async () => {
    const [watched] = watchTools(
      [tool("tasks", async () => ({ text: "1 task." }))],
      FIRST_MATE_CALLER,
    );
    await watched.run({});
    await watched.run({});
    expect(newestToolActivity()).toBe(2);
    setToolActivity(false);
    expect(recentToolActivity()).toEqual([]);
    await watched.run({});
    expect(recentToolActivity()).toEqual([]);
    setToolActivity(true);
    await watched.run({});
    expect(recentToolActivity().map((event) => event.seq)).toEqual([1]);
  });

  it("answers only what is newer than the number a page already has", async () => {
    const [watched] = watchTools(
      [tool("tasks", async () => ({ text: "1 task." }))],
      FIRST_MATE_CALLER,
    );
    for (let call = 0; call < 3; call += 1) await watched.run({});
    expect(recentToolActivity(40, 1).map((event) => event.seq)).toEqual([2, 3]);
    expect(recentToolActivity(1).map((event) => event.seq)).toEqual([3]);
  });
});

describe("a command on the feed", () => {
  it("shows the command line as typed, with what it printed", async () => {
    const outcome = { exitCode: 0, stdout: "FORK-1031 running Show every tool call\n" };
    const answered = await watchCommand(
      PERSON_CALLER,
      { bin: "infinitary-axi", argv: ["tasks", "--text", "tool call"] },
      async () => outcome,
    );
    expect(answered).toBe(outcome);
    expect(recentToolActivity()).toMatchObject([
      {
        kind: "command",
        tool: "infinitary-axi",
        ran: "infinitary-axi tasks --text 'tool call'",
        caller: PERSON_CALLER,
        outcome: "ok",
        returned: "FORK-1031 running Show every tool call\n",
      },
    ]);
  });

  // docs/tool-activity.md, "What a call keeps": a command's line is its arguments, so it keeps as many.
  it("keeps at most ARGS_SHOWN characters of a command line and says how many it cut", async () => {
    const body = "<p>Built the feed and its page.</p>".repeat(100);
    await watchCommand(
      { task: "467cd2e9" },
      { bin: "infinitary-card-axi", argv: ["emit", "--body", body] },
      async () => ({ exitCode: 0, stdout: "card-1\n" }),
    );
    const typed = `infinitary-card-axi emit --body '${body}'`;
    const [event] = recentToolActivity();
    expect(event?.ran).toBe(typed.slice(0, ARGS_SHOWN));
    expect(event?.argsOmitted).toBe(typed.length - ARGS_SHOWN);
    expect(event?.args).toBe("");
  });

  it("shows a failed command with its exit status", async () => {
    await watchCommand(
      { task: "467cd2e9" },
      { bin: "infinitary-browser-axi", argv: ["open"] },
      async () => ({ exitCode: 2, stdout: "error: open needs an address\n" }),
    );
    expect(recentToolActivity()).toMatchObject([
      { outcome: "error", returned: "exit 2\nerror: open needs an address\n" },
    ]);
  });

  it("leaves out a quiet command", async () => {
    await watchCommand(
      { task: "467cd2e9" },
      { bin: "infinitary-load-axi", argv: ["claim", "--pid", "4242"], quiet: true },
      async () => ({ exitCode: 0, stdout: "hold: 1\n" }),
    );
    expect(recentToolActivity()).toEqual([]);
  });
});

describe("a connected program's call on the feed", () => {
  it("shows what a pictured answer said and how many pictures came with it", async () => {
    const value = new PicturedAnswer({ shown: "Settings" }, [
      { data: "iVBORw0KGgo=", mimeType: "image/png" },
    ]);
    const answered = await watchConnectorCall(
      "beads-bridge",
      "screenshot",
      { screen: "settings" },
      async () => value,
    );
    expect(answered).toBe(value);
    expect(recentToolActivity()).toMatchObject([
      {
        tool: "screenshot",
        ran: "screenshot(screen)",
        caller: "beads-bridge",
        returned: '{"shown":"Settings"}',
        pictures: 1,
      },
    ]);
  });

  // docs/tool-activity.md, "What a call keeps": a tool's pictures are counted,
  // never kept, and so are the recordings and files card_media answers.
  it("counts card_media's picture and keeps no bytes of a picture, a recording or a file", async () => {
    const gif = "R0lGODlhAQABAIAAAP///wAAACwAAAAAAQABAAACAkQBADs=";
    const pdf = Buffer.from("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n").toString("base64");
    const sha256 = "9cd7cf199d804501d42bdac4121fab7239452011cc3d994be69cf5078218cad1";
    const dispatch = async (channel: string) => {
      if (channel === "inf:cards:picture") return { contentType: "image/gif", data: gif };
      if (channel === "inf:cards:media") return { contentType: "image/gif", size: 35, data: gif };
      return { name: "report.pdf", bytes: 45, sha256, offset: 0, data: pdf };
    };
    for (const input of [
      { kind: "picture", id: "card-ship" },
      { kind: "media", id: "rec-1" },
      { kind: "file", id: "card-ship", name: "report.pdf" },
    ])
      await watchConnectorCall("beads-bridge", "card_media", input, () =>
        cardMediaContent(dispatch, input),
      );
    const image = '[{"type":"image","mimeType":"image/gif"}]';
    const [picture, media, file] = recentToolActivity();
    expect(picture).toMatchObject({ pictures: 1, returned: image });
    expect(media).toMatchObject({ pictures: 1, returned: image });
    expect(file).toMatchObject({ pictures: 0 });
    expect(JSON.parse(file?.returned ?? "")).toEqual([
      {
        type: "resource",
        resource: {
          uri: "infinitary://card/card-ship/file/report.pdf",
          mimeType: "application/octet-stream",
        },
      },
      {
        type: "text",
        text: `{"name":"report.pdf","sha256":"${sha256}","size":45,"offset":0,"length":45}`,
      },
    ]);
  });
});
