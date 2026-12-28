import { LOCAL_VOICE_MODEL, LOCAL_VOICE_NAME } from "@shared/liveVoice";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WebSocketServer } from "ws";
import { CALL_SETUP } from "../../prompts/liveVoiceCall";
import { type AppDatabase, openInMemoryDatabase } from "../../storage/db";
import { SettingsStore } from "../../storage/settingsStore";
import { LiveVoiceModels, type LiveVoiceModelsOptions } from "../liveVoiceModels";
import type { VoiceEvents } from "../voiceSession";

/**
 * The voice on this computer, from the list through its test call to a call,
 * against a stand-in for pi-speech on real sockets. It shows what the app
 * sends and does, never how well the real models hear or speak.
 */

const TOKEN = "stand-in-token";
let server: WebSocketServer;
let db: AppDatabase;
let models: LiveVoiceModels;
let hear: (text: string) => void = () => {};
const tokens: (string | undefined)[] = [];

beforeEach(async () => {
  server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await new Promise((resolve) => server.once("listening", resolve));
  server.on("connection", (socket, request) => {
    tokens.push(request.headers.authorization);
    if (request.url === "/listen") {
      hear = (text) => socket.send(JSON.stringify({ type: "final", text }));
    } else {
      socket.on("message", (data) => {
        const asked = JSON.parse(String(data)) as { type: string; id: string };
        if (asked.type !== "speak") return;
        socket.send(JSON.stringify({ type: "start", id: asked.id, sampleRate: 44_100 }));
        const head = Buffer.from([asked.id.length, ...Buffer.from(asked.id)]);
        socket.send(Buffer.concat([head, Buffer.alloc(8_820)]));
        socket.send(JSON.stringify({ type: "done", id: asked.id }));
      });
    }
    socket.send(JSON.stringify({ type: "ready" }));
  });
  const { port } = server.address() as { port: number };
  db = openInMemoryDatabase();
  models = new LiveVoiceModels({
    settings: new SettingsStore(db),
    keys: { available: () => false },
    grokAccounts: () => [],
    bedrock: { accounts: () => [] },
    openAi: { accounts: () => [] },
    openRouter: { accounts: () => [] },
    local: {
      supported: () => true,
      ready: async () => ({ url: `http://127.0.0.1:${port}`, token: TOKEN }),
      close: () => {},
    },
    recordUsage: () => {},
    testCallMs: 4_000,
  } as unknown as LiveVoiceModelsOptions);
});

afterEach(async () => {
  for (const socket of server.clients) socket.terminate();
  await new Promise((resolve) => server.close(resolve));
  db.close();
});

it("is picked after its approval and test call, then hears, asks for work and speaks", async () => {
  await models.refresh();
  expect(models.models()).toEqual([
    { source: "local", model: LOCAL_VOICE_MODEL, name: LOCAL_VOICE_NAME },
  ]);
  const view = await models.set({
    pick: { source: "local", model: LOCAL_VOICE_MODEL },
    approve: 1,
  });
  expect(view.check).toEqual({ outcome: "passed" });
  expect(view.state).toBe("ready");

  const heard: string[] = [];
  const asked: { id: string; request: string }[] = [];
  let audio = 0;
  const events: VoiceEvents = {
    audio: (pcm) => {
      audio += pcm.length;
    },
    cut: () => {},
    heard: (text) => heard.push(text),
    said: () => {},
    work: (call) => asked.push(call),
    usage: () => {},
    closed: () => {},
  };
  const opened = await models.open(CALL_SETUP, events);
  expect(opened.model).toEqual({ provider: "local", id: LOCAL_VOICE_MODEL });
  hear("Show me the next card.");
  await vi.waitFor(() => expect(asked).toHaveLength(1));
  expect(heard).toEqual(["Show me the next card."]);
  opened.session.sendResult(asked[0]?.id ?? "", "Here is the next card.", true);
  await vi.waitFor(() => expect(audio).toBeGreaterThanOrEqual(4_798));
  expect(new Set(tokens)).toEqual(new Set([`Bearer ${TOKEN}`]));
  opened.session.close();
});
