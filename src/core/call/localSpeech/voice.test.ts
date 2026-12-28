import { EventEmitter } from "node:events";
import { expect, it } from "vitest";
import { WORK_FAILED_RESULT } from "../../prompts/liveVoiceCall";
import type { OpenSocket, VoiceEvents } from "../voiceSession";
import { openLocalVoice } from "./voice";
import { downsampler, isEcho, meaningful, spokenSentences } from "./words";

/**
 * A local call against stand-ins for pi-speech's two sockets: this shows what
 * the app sends and does, never how well the real models hear or speak.
 */

class FakeSocket extends EventEmitter {
  readonly sent: unknown[] = [];
  readyState = 1 as const;
  send(data: unknown): void {
    this.sent.push(typeof data === "string" ? JSON.parse(data) : data);
  }
  close(): void {
    this.emit("close");
  }
  says(message: object): void {
    this.emit("message", Buffer.from(JSON.stringify(message)), false);
  }
  speaks(id: string, samples: number): void {
    const head = Buffer.from([id.length, ...Buffer.from(id)]);
    this.emit("message", Buffer.concat([head, Buffer.alloc(samples * 2)]), true);
  }
}

async function call() {
  const sockets = new Map<string, FakeSocket>();
  const log: unknown[][] = [];
  let time = 0;
  const events: VoiceEvents = {
    audio: (pcm) => log.push(["audio", pcm.length]),
    cut: () => log.push(["cut"]),
    heard: (text) => log.push(["heard", text]),
    said: (text) => log.push(["said", text]),
    work: (request) => log.push(["work", request.id, request.request]),
    usage: () => {},
    closed: (how) => log.push(["closed", how]),
  };
  const opening = openLocalVoice({
    server: { url: "http://127.0.0.1:1", token: "t" },
    events,
    now: () => time,
    open: ((url: string) => {
      const socket = new FakeSocket();
      sockets.set(new URL(url).pathname, socket);
      queueMicrotask(() => socket.says({ type: "ready" }));
      return socket;
    }) as unknown as OpenSocket,
  });
  const session = await opening;
  const listen = sockets.get("/listen");
  const speak = sockets.get("/speak/stream");
  if (!listen || !speak) throw new Error("both sockets open");
  return { session, listen, speak, log, at: (ms: number) => (time = ms) };
}

it("sends what the person said to the first mate and says its reply", async () => {
  const { session, listen, speak, log } = await call();
  session.sendAudio(Buffer.alloc(4));
  expect(listen.sent).toEqual([Buffer.alloc(4)]);
  listen.says({ type: "final", text: "What is on the board?" });
  expect(log).toEqual([
    ["heard", "What is on the board?"],
    ["work", "local-1", "What is on the board?"],
  ]);
  log.length = 0;
  session.sendResult(
    "local-1",
    "Two cards wait. The **first** is a [merge](https://x.test).",
    true,
  );
  expect(speak.sent).toEqual([
    { type: "speak", id: "s1", text: "Two cards wait." },
    { type: "speak", id: "s2", text: "The first is a merge." },
  ]);
  speak.says({ type: "start", id: "s1", sampleRate: 44_100 });
  speak.speaks("s1", 4_410);
  expect(log).toEqual([
    ["said", "Two cards wait. "],
    ["audio", 4_800],
  ]);
});

it("stops speaking for words, never for noise or its own voice heard back", async () => {
  const { session, listen, speak, log, at } = await call();
  session.sendResult("a", "The sign in card is waiting for you.", true);
  speak.says({ type: "start", id: "s1", sampleRate: 24_000 });
  speak.speaks("s1", 24_000);
  log.length = 0;
  listen.says({ type: "speech_start" });
  listen.says({ type: "final", text: "Um, hmm." });
  listen.says({ type: "final", text: "the sign in card is waiting" });
  expect(log).toEqual([]);
  at(500);
  listen.says({ type: "final", text: "stop" });
  expect(log).toEqual([["cut"], ["heard", "stop"], ["work", "local-1", "stop"]]);
  expect(speak.sent.at(-1)).toEqual({ type: "cancel" });
  log.length = 0;
  speak.speaks("s1", 100);
  expect(log).toEqual([]);
});

it("says a failed turn in plain words and keeps a covered request silent", async () => {
  const { session, speak } = await call();
  session.sendResult("a", "Covered.", false);
  session.sendResult("b", WORK_FAILED_RESULT, true);
  expect(speak.sent).toEqual([
    { type: "speak", id: "s1", text: "That did not finish." },
    { type: "speak", id: "s2", text: "Something went wrong on my side." },
  ]);
});

it("ends the call when the speech server goes", async () => {
  const { listen, log } = await call();
  listen.close();
  expect(log).toEqual([["closed", "provider-closed"]]);
});

it("tells words from sounds and echoes", () => {
  expect(meaningful("Uh, mm-hmm.")).toBe(false);
  expect(meaningful("No")).toBe(true);
  expect(isEcho("no stop", ["no stop"])).toBe(false);
  expect(isEcho("open the sub agent card", ["Open the subagent cards."])).toBe(true);
  expect(isEcho("put that card aside please", ["The card is waiting."])).toBe(false);
});

it("cuts a reply into sentences without its marks", () => {
  expect(spokenSentences("# Done\n- It's `ready`. See https://x.test/a.")).toEqual([
    "Done",
    "It's ready.",
    "See a link",
  ]);
  expect(spokenSentences("a ".repeat(300)).every((piece) => piece.length <= 400)).toBe(true);
});

it("turns the voice's rate into the call's across pieces of any size", () => {
  const down = downsampler(44_100, 24_000);
  const piece = Buffer.alloc(1_000 * 2);
  let samples = 0;
  for (let i = 0; i < 44; i++) samples += down(piece).length / 2;
  samples += down(Buffer.alloc(100 * 2)).length / 2;
  expect(Math.abs(samples - 24_000)).toBeLessThanOrEqual(1);
});
