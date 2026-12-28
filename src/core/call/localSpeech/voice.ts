/**
 * A call's voice on this computer (docs/live-voice.md, "On this computer"):
 * pi-speech hears and speaks, and no model sits between. Everything the person
 * says goes to the first mate as `work`, and the first mate's reply is said as
 * it was written. The card in front goes with each request as it does on every
 * call, so the first mate answers and moves cards itself; this voice presses
 * nothing.
 */

import { WORK_FAILED_RESULT, WORK_SLOW_RESULT } from "../../prompts/liveVoiceCall";
import type { OpenSocket, Socket, VoiceEvents, VoiceSession } from "../voiceSession";
import type { SpeechAddress } from "./server";
import { downsampler, ECHO_TAIL_MS, isEcho, meaningful, spokenSentences } from "./words";

const OUTPUT_RATE = 24_000;
const OPEN_MS = 20_000;
/** How many of the voice's last sentences an echo is compared with. */
const SAID_KEPT = 12;

/** What is said for the two results worded as notes to a voice model. */
const SAID_FOR: Readonly<Record<string, string>> = {
  // i18n-exempt: said on a call, in the served English of the results they stand for
  [WORK_FAILED_RESULT]: "That did not finish. Something went wrong on my side.",
  // i18n-exempt: said on a call, in the served English of the results they stand for
  [WORK_SLOW_RESULT]: "I'm still working on it, and will put the answer in our conversation.",
};

type Sentence = { text: string; resample?: (pcm: Buffer) => Buffer };

/** A socket once the server said it is ready on it. */
function ready(socket: Socket): Promise<void> {
  return new Promise((resolve, reject) => {
    // i18n-exempt: never shown; the call reads any failure as an unreachable voice
    const timer = setTimeout(() => done(new Error("timeout")), OPEN_MS);
    const done = (error?: Error) => {
      clearTimeout(timer);
      socket.off("message", heard);
      if (error) reject(error);
      else resolve();
    };
    const heard = (data: unknown) => {
      if (parsed(data)?.type === "ready") done();
    };
    socket.on("message", heard);
    socket.once("error", (error: Error) => done(error));
    // i18n-exempt: never shown; the call reads any failure as an unreachable voice
    socket.once("close", () => done(new Error("the speech server closed the connection")));
  });
}

function parsed(data: unknown): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(String(data));
    return value && typeof value === "object" ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

export async function openLocalVoice(input: {
  server: SpeechAddress;
  events: VoiceEvents;
  open: OpenSocket;
  now?: () => number;
}): Promise<VoiceSession> {
  const { events } = input;
  const now = input.now ?? Date.now;
  const base = input.server.url.replace(/^http/, "ws");
  // i18n-exempt: an HTTP header, not words
  const headers = { Authorization: `Bearer ${input.server.token}` };
  const listen = input.open(`${base}/listen`, headers);
  const speak = input.open(`${base}/speak/stream`, headers);
  // Errors reach the call as a close; unheard, they would end the app.
  listen.on("error", () => {});
  speak.on("error", () => {});
  try {
    await Promise.all([ready(listen), ready(speak)]);
  } catch (error) {
    listen.close();
    speak.close();
    throw error;
  }

  const sentences = new Map<string, Sentence>();
  const said: string[] = [];
  /** Until when the window still plays what it was sent. */
  let playsUntil = 0;
  let requests = 0;
  let asked = 0;
  let closed = false;

  const lost = () => {
    if (closed) return;
    closed = true;
    listen.close();
    speak.close();
    events.closed("provider-closed");
  };

  const request = (text: string) => events.work({ id: `local-${++requests}`, request: text });

  /** Stops what is being said and what waits to be. */
  const hush = () => {
    if (sentences.size > 0) speak.send(JSON.stringify({ type: "cancel" }));
    sentences.clear();
    playsUntil = 0;
    events.cut();
  };

  const say = (reply: string) => {
    for (const text of spokenSentences(reply)) {
      const id = `s${++asked}`;
      sentences.set(id, { text });
      speak.send(JSON.stringify({ type: "speak", id, text }));
    }
  };

  listen.on("message", (data: unknown) => {
    if (closed) return;
    const message = parsed(data);
    if (message?.type !== "final" || typeof message.text !== "string") return;
    const text = message.text.trim();
    if (!meaningful(text)) return;
    const speaking = sentences.size > 0 || now() < playsUntil;
    if ((speaking || now() < playsUntil + ECHO_TAIL_MS) && isEcho(text, said)) return;
    // Words, not a sound, talk over the voice.
    if (speaking) hush();
    events.heard(text);
    request(text);
  });

  speak.on("message", (data: Buffer, binary?: boolean) => {
    if (closed) return;
    if (binary) {
      const length = data[0] ?? 0;
      const sentence = sentences.get(data.subarray(1, 1 + length).toString());
      if (!sentence?.resample) return;
      const pcm = sentence.resample(data.subarray(1 + length));
      if (pcm.length === 0) return;
      playsUntil = Math.max(playsUntil, now()) + pcm.length / ((OUTPUT_RATE * 2) / 1000);
      events.audio(pcm);
      return;
    }
    const message = parsed(data);
    const id = typeof message?.id === "string" ? message.id : "";
    const sentence = sentences.get(id);
    if (!sentence) return;
    if (message?.type === "start" && typeof message.sampleRate === "number") {
      sentence.resample = downsampler(message.sampleRate, OUTPUT_RATE);
      said.push(sentence.text);
      said.splice(0, said.length - SAID_KEPT);
      events.said(`${sentence.text} `);
    } else if (message?.type === "done" || message?.type === "error") sentences.delete(id);
  });

  listen.once("close", lost);
  speak.once("close", lost);

  return {
    sendAudio(pcm) {
      if (!closed) listen.send(pcm);
    },
    // The card goes to the first mate with each request.
    setCard() {},
    sendResult(_id, result, speakIt) {
      if (!closed && speakIt) say(SAID_FOR[result] ?? result);
    },
    sendText(text) {
      if (!closed) request(text);
    },
    tellEarlier(_request, result, speakIt) {
      if (!closed && speakIt) say(SAID_FOR[result] ?? result);
    },
    close() {
      if (closed) return;
      closed = true;
      listen.close();
      speak.close();
    },
  };
}
