import { mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_VOICE_SERVICE, voiceServiceAddress } from "@shared/fork_voiceService";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type WebSocket, WebSocketServer } from "ws";
import { WORK_FAILED_RESULT, WORK_SLOW_RESULT } from "../prompts/liveVoiceCall";
import { ForkLiveVoiceModels } from "./fork_liveVoiceModels";
import { callEndOf, openVoiceService } from "./fork_voiceService";
import { type LiveVoiceModelsOptions, NoVoice } from "./liveVoiceModels";
import type { VoiceEvents } from "./voiceSession";

/** The person's own voice service, with a stand-in for it: what the app sends, and what it does with what comes. */

let server: WebSocketServer;
let address: string;
let service: WebSocket | undefined;
let received: unknown[];
let events: [string, ...unknown[]][];

const heard = <K extends string>(name: K) =>
  ((...given: unknown[]) => void events.push([name, ...given])) as never;
const listener: VoiceEvents = {
  audio: heard("audio"),
  heard: heard("heard"),
  hearing: heard("hearing"),
  said: heard("said"),
  cut: heard("cut"),
  usage: heard("usage"),
  work: heard("work"),
  press: heard("press"),
  speaking: heard("speaking"),
  taken: heard("taken"),
  closed: heard("closed"),
};
const until = async (fits: () => boolean) => {
  for (let i = 0; i < 200 && !fits(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  expect(fits()).toBe(true);
};
const say = (message: unknown) => service?.send(JSON.stringify(message));

beforeEach(async () => {
  received = [];
  events = [];
  service = undefined;
  server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await new Promise((resolve) => server.once("listening", resolve));
  address = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/outside`;
  server.on("connection", (socket) => {
    service = socket;
    socket.on("message", (data, binary) => {
      if (binary) return void received.push(data);
      const message = JSON.parse(String(data));
      received.push(message);
      if (message.type === "start") say({ type: "ready", filter: false });
    });
  });
});
afterEach(async () => {
  for (const client of server.clients) client.terminate();
  await new Promise((resolve) => server.close(resolve));
});

const setup = { instructions: "Be brief.", tools: [] };

describe("a call at the person's own voice service", () => {
  it("opens once the service is ready and passes on what it asks of the filter", async () => {
    const asked: boolean[] = [];
    const session = await openVoiceService({
      address,
      setup,
      events: listener,
      onFilter: (on) => asked.push(on),
    });
    session.close();
    expect(received[0]).toEqual({ type: "start", version: 1, ...setup });
    expect(asked).toEqual([false]);
  });

  it("passes sound, words, cuts and requests to the call", async () => {
    const session = await openVoiceService({
      address,
      setup,
      events: listener,
      onFilter() {},
    });
    session.sendAudio(Buffer.from([1, 2]));
    service?.send(Buffer.from([3, 4]));
    say({ type: "heard", text: "What is open?" });
    say({ type: "work", id: "voice-1", request: "What is open?" });
    say({ type: "said", text: "Two things. " });
    say({ type: "cut" });
    say({ type: "a later version's word" });
    await until(() => events.length === 5);
    expect(received[1]).toEqual(Buffer.from([1, 2]));
    expect(events.map(([name]) => name)).toEqual(["audio", "heard", "work", "said", "cut"]);
    expect(events[2]?.[1]).toMatchObject({ id: "voice-1", request: "What is open?" });
    session.close();
  });

  it("returns each result with what came of it", async () => {
    const session = await openVoiceService({ address, setup, events: listener, onFilter() {} });
    session.sendResult("voice-1", "Two things.", true);
    session.sendResult("voice-2", WORK_FAILED_RESULT, true);
    session.sendResult("voice-3", WORK_SLOW_RESULT, false);
    await until(() => received.length === 4);
    expect(received.slice(1)).toMatchObject([
      { type: "result", id: "voice-1", text: "Two things.", speak: true, outcome: "answered" },
      { id: "voice-2", outcome: "failed" },
      { id: "voice-3", speak: false, outcome: "slow" },
    ]);
    session.close();
  });

  it("tells a hang-up at the service from a lost connection", async () => {
    await openVoiceService({ address, setup, events: listener, onFilter() {} });
    say({ type: "end" });
    service?.close();
    await until(() => events.length === 1);
    const [, how, detail] = events[0] as [string, "provider-closed", { type?: string }];
    expect(callEndOf(how, detail)).toBe("hung-up");
    expect(callEndOf("provider-closed", { code: 1006 } as never)).toBe("provider-closed");
    expect(callEndOf("failed", undefined)).toBe("failed");
  });
});

describe("the setting", () => {
  let dir: string;
  const models = () =>
    new ForkLiveVoiceModels({ userDataDir: dir } as unknown as LiveVoiceModelsOptions & {
      userDataDir: string;
    });
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "voice-service-"));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("is off until the person turns it on, and is kept", async () => {
    expect(await models().service.view()).toEqual({ ...DEFAULT_VOICE_SERVICE, filtered: true });
    await models().service.set({ on: true, address: ` ${address} `, filter: "service" });
    expect(await models().service.get()).toEqual({ on: true, address, filter: "service" });
  });

  it("filters the microphone as the service asks, unless the person decides", async () => {
    const voices = models();
    await voices.service.set({ on: true, address, filter: "service" });
    const { session, model } = await voices.open(setup as never, listener);
    expect(model).toEqual({ provider: "voice-service", id: "voice-service" });
    expect((await voices.service.view()).filtered).toBe(false);
    await voices.service.set({ on: true, address, filter: "on" });
    expect((await voices.service.view()).filtered).toBe(true);
    await voices.service.set({ on: true, address, filter: "off" });
    expect((await voices.service.view()).filtered).toBe(false);
    session.close();
  });

  it("says when the service can't be reached", async () => {
    const voices = models();
    await voices.service.set({ on: true, address: "ws://127.0.0.1:9/outside", filter: "service" });
    await expect(voices.open(setup as never, listener)).rejects.toBeInstanceOf(NoVoice);
  });

  it("takes an open address only on this computer, and none with a password in it", async () => {
    expect(voiceServiceAddress("wss://voice.example/outside")).toBe("wss://voice.example/outside");
    expect(voiceServiceAddress("ws://voice.example/outside")).toBeUndefined();
    expect(voiceServiceAddress("wss://me:secret@voice.example/")).toBeUndefined();
    await expect(
      models().service.set({ on: true, address: "nowhere", filter: "on" }),
    ).rejects.toThrow();
  });
});
