import { readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cardChannels } from "@shared/channels/cards";
import { talkChannels } from "@shared/channels/talk";
import { CONNECTOR_ABILITIES } from "@shared/connector";
import { describe, expect, it, vi } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  reboot,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import { JPEG_BASE64, jpegImage, pngImage } from "../../../tests/helpers/images";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { connectorTaskMoves } from "../orchestrator/fork_moveStartedTask";
import { TaskService } from "../tasks/taskService";
import { TIMELINE_CAP } from "../tasks/timelineCompaction";
import { Connector, type ConnectorOptions } from "./connector";

/**
 * docs/connector.md, "Pictures". Source: the captain's "it a flaw we need to
 * fix", of a program that had their iPhone screenshot and could hand neither
 * the first mate nor a crewmate more than a description of it.
 */

fakeCrewTimersEachTest();

/** A real iPhone screenshot of 591 KB: its base64 alone is past what one request to the door may hold. */
const SCREENSHOT = join(process.cwd(), "packaging/app-store/pictures/iphone-hero.png");

const CARD = { id: "card-plan", title: "Plan the chat view", body: "<p>Ready</p>", offerId: "o1" };
const TASK = { id: "task-33", key: "CHAT-33", title: "Chat thread view" };

function connect(
  host: Partial<ConnectorOptions["host"]> = {},
  answers: (channel: string, args: unknown[]) => unknown = () => ({}),
) {
  const connector = new Connector({
    dataDir: scratchDir("infinitary-connector-pictures-"),
    host: { note: () => ({}), holds: () => new Map(), ...host },
    raiseCard: () => {},
    withdrawCard: () => {},
  });
  const sent: { channel: string; args: unknown[] }[] = [];
  connector.bind(async (channel, args) => {
    if (channel === "inf:cards:list") return [CARD];
    if (channel === "inf:tasks:board") return { tasks: [{ id: TASK.id, projectId: "chat" }] };
    if (channel === "inf:tasks:keys") return [TASK];
    if (channel === "inf:conversation:last-turn") return null;
    sent.push({ channel, args });
    return answers(channel, args);
  });
  connector.store.ensure("duet", { abilities: [...CONNECTOR_ABILITIES], grants: [] });
  connector.store.allow("duet", [...CONNECTOR_ABILITIES], []);
  const call = async (name: string, args: unknown) => {
    const line = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } };
    const { result } = JSON.parse(await connector.handle("duet", JSON.stringify(line)));
    return { refused: result.isError === true, text: result.content[0].text as string };
  };
  return { connector, call, sent };
}

/** Each call of the ask with its words, and the pictures of what it asked the app, read by that request's own schema. */
const SENDS = [
  {
    tool: "talk_to_first_mate",
    args: { words: "I want a view like this", wait_seconds: 0 },
    channel: "inf:converse",
    images: (args: unknown[]) => {
      const [turn] = talkChannels["inf:converse"].request.parse(args);
      return typeof turn === "string" ? undefined : turn.images;
    },
  },
  {
    tool: "reply",
    args: { card: CARD.id, words: "I want a view like this" },
    channel: "inf:cards:reply",
    images: (args: unknown[]) => {
      const [, reply] = cardChannels["inf:cards:reply"].request.parse(args);
      return typeof reply === "string" ? undefined : reply.images;
    },
  },
  {
    tool: "steer_task",
    args: { key: TASK.key, words: "I want a view like this" },
    channel: "inf:task:steer",
    images: (args: unknown[]) => talkChannels["inf:task:steer"].request.parse(args)[2]?.images,
  },
];

describe("pictures a program sends with its words", () => {
  it.each(SENDS)(
    "go with $tool, sent whole or named by path",
    async ({ tool, args, channel, images }) => {
      const { call, sent } = connect({}, () => ({ ok: true }));
      const answer = await call(tool, {
        ...args,
        images: [{ ...jpegImage, name: "bubble.jpg" }, { path: SCREENSHOT }],
      });

      expect(answer.refused, answer.text).toBe(false);
      expect(sent.map((one) => one.channel)).toEqual([channel]);
      const [inline, byPath] = images(sent[0]?.args ?? []) ?? [];
      expect(inline).toEqual({ mimeType: "image/jpeg", data: JPEG_BASE64, name: "bubble.jpg" });
      expect(byPath).toMatchObject({ mimeType: "image/png", name: "iphone-hero.png" });
      expect(Buffer.from(byPath?.data ?? "", "base64").equals(readFileSync(SCREENSHOT))).toBe(true);
    },
  );

  it("refuses a path that names no picture file, and sends nothing", async () => {
    const dir = scratchDir("infinitary-connector-no-picture-");
    writeFileSync(join(dir, "notes.png"), "These are words, not a picture.\n");
    symlinkSync(SCREENSHOT, join(dir, "link.png"));
    const { call, sent } = connect();
    const refusals = [];
    for (const path of [
      "packaging/app-store/pictures/iphone-hero.png",
      join(dir, "notes.png"),
      join(dir, "link.png"),
      join(dir, "missing.png"),
      dir,
    ]) {
      const answer = await call("steer_task", {
        key: TASK.key,
        words: "Like this",
        images: [pngImage, { path }],
      });
      expect(answer.refused, path).toBe(true);
      refusals.push(answer.text.replace(path, "<path>"));
    }
    // A path's refusal never says what is there instead.
    expect(new Set(refusals).size).toBe(1);
    expect(sent).toEqual([]);
  });

  it("reads no file for a program limited to one project", async () => {
    const { connector, call, sent } = connect();
    connector.tick("duet", { project: "chat" });
    const answer = await call("choose", {
      card: CARD.id,
      version: "o1",
      button: "go",
      images: [{ path: SCREENSHOT }],
    });
    expect(answer).toMatchObject({
      refused: true,
      text: expect.stringContaining("limited to one project, so it reads no file"),
    });
    expect(sent).toEqual([]);
  });
});

describe("pictures a program starts a task with", () => {
  const ASK = { title: "Chat thread view", goal: "The chat looks like the screenshot." };
  const started = () => {
    const crewmate = fakeCrewmate();
    const h = setup(crewmate);
    const { call } = connect(connectorTaskMoves(h.tasks, h.supervisor), (channel, args) => {
      if (channel === "inf:tasks:detail") return h.tasks.get(args[0] as string);
      throw new Error(`unstood channel ${channel}`);
    });
    return { h, crewmate, call };
  };

  it("ride the crewmate's first turn", async () => {
    const { h, crewmate, call } = started();
    const answer = await call("new_task", { ...ASK, images: [{ path: SCREENSHOT }, jpegImage] });
    expect(answer.refused, answer.text).toBe(false);
    const [task] = h.tasks.list();
    await h.supervisor.starts.startingBehind(task?.id ?? "");
    await tick();

    expect(crewmate.promptImageCalls[0]).toEqual([
      { mimeType: "image/png", data: readFileSync(SCREENSHOT).toString("base64") },
      { mimeType: "image/jpeg", data: JPEG_BASE64 },
    ]);
    expect(crewmate.promptCalls[0]).toContain("iphone-hero.png: ");
  });

  it("are still there when the first start fails and the task starts after a relaunch", async () => {
    const { h, call } = started();
    vi.mocked(h.sessions.open).mockRejectedValueOnce(new Error("Claude is not signed in here."));
    expect((await call("new_task", { ...ASK, images: [jpegImage] })).refused).toBe(false);
    const [task] = h.tasks.list();
    const taskId = task?.id ?? "";
    await h.supervisor.starts.startingBehind(taskId);
    await tick();
    expect(h.tasks.get(taskId)?.status).toBe("open");
    await h.supervisor.disposeAll();

    const later = fakeCrewmate();
    const tasks = new TaskService({ db: h.db, strict: true });
    const relaunched = reboot(h, async () => later, { tasks });
    try {
      await relaunched.starts.startQueuedNow(taskId);
      await relaunched.starts.startingBehind(taskId);
      await tick();
      expect(later.promptImageCalls[0]).toEqual([{ mimeType: "image/jpeg", data: JPEG_BASE64 }]);
    } finally {
      await relaunched.disposeAll();
    }
  });

  it("stay on a task whose history grew past what a timeline keeps whole", async () => {
    const { h, call } = started();
    await call("new_task", { ...ASK, images: [jpegImage] });
    const taskId = h.tasks.list()[0]?.id ?? "";
    for (let line = 0; line <= TIMELINE_CAP; line += 1)
      h.tasks.noteProgress(taskId, `Drew the message bar again, part ${line}.`);
    expect(h.tasks.timeline(taskId).some((event) => event.kind === "compacted")).toBe(true);
    expect(h.tasks.capture.pictures(taskId).map((ref) => ref.mimeType)).toEqual(["image/jpeg"]);
  });

  it("file nothing when a picture is not the type it says", async () => {
    const { h, call } = started();
    const answer = await call("new_task", {
      ...ASK,
      images: [{ mimeType: "image/png", data: JPEG_BASE64 }],
    });
    expect(answer.refused).toBe(true);
    expect(h.tasks.list()).toEqual([]);
  });
});
