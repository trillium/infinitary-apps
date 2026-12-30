import type { CallEnd } from "@shared/liveVoice";
import { WORK_FAILED_RESULT, WORK_SLOW_RESULT } from "../prompts/liveVoiceCall";
import {
  type OpenSocket,
  openSocket,
  parse,
  socketClosed,
  untilReady,
  type VoiceClosed,
  type VoiceClosedDetail,
  type VoiceEvents,
  type VoicePressArgs,
  type VoiceSession,
  type VoiceSetup,
  workCall,
} from "./voiceSession";

/**
 * A call's voice at the person's own voice service (docs/fork_voice-service.md).
 * The service hears, speaks and decides; this passes sound both ways and the
 * service's words, cuts, requests and presses on to the call as they come, so
 * a change to the service needs no new build of this app.
 */

/** How the service says the person hung up through it, as a session's end names it. */
const HUNG_UP = "hung-up";

/** A call's end from its session's: the service ends a call the person asked it to end. */
export function callEndOf(how: VoiceClosed, detail: VoiceClosedDetail | undefined): CallEnd {
  if (how === "failed") return "failed";
  return detail?.type === HUNG_UP ? "hung-up" : "provider-closed";
}

const isText = (value: unknown): value is string => typeof value === "string";
const openMark = (opens: unknown): [] | [true] => (opens === true ? [true] : []);
const itemOf = (item: unknown): [] | [string] => (isText(item) ? [item] : []);

/** A press's arguments: every string the service sent beside its id and move. */
function pressArgs(message: Record<string, unknown>): VoicePressArgs {
  const { type: _type, id: _id, move: _move, ...rest } = message;
  return Object.fromEntries(Object.entries(rest).filter(([, value]) => isText(value)));
}

/** What a result says of its request, so the service words the two that are notes to a voice model itself. */
function outcomeOf(result: string): "answered" | "failed" | "slow" {
  if (result === WORK_FAILED_RESULT) return "failed";
  return result === WORK_SLOW_RESULT ? "slow" : "answered";
}

export async function openVoiceService(input: {
  address: string;
  setup: Pick<VoiceSetup, "instructions" | "tools">;
  events: VoiceEvents;
  /** What the service asks of the window's microphone filter, heard before the window opens it. */
  onFilter(on: boolean): void;
  open?: OpenSocket;
}): Promise<VoiceSession> {
  const { events } = input;
  const socket = (input.open ?? openSocket)(input.address, {});
  let ready = false;
  let closed = false;
  let hungUp = false;

  const hear = (message: Record<string, unknown>) => {
    const { type, text, id, item, on } = message;
    if (type === "cut") events.cut();
    else if (type === "end") hungUp = true;
    else if (type === "speaking") events.speaking?.(on === true);
    else if (type === "taken") events.taken?.(...itemOf(item));
    else if (type === "said" && isText(text)) events.said(text, ...openMark(message.opens));
    else if (type === "heard" && isText(text)) events.heard(text, ...itemOf(item));
    else if (type === "hearing" && isText(text) && isText(item)) events.hearing?.(text, item);
    else if (type === "work" && isText(id)) events.work(workCall(id, message));
    else if (type === "press" && isText(id) && isText(message.move))
      events.press?.({ id, move: message.move, ...pressArgs(message) });
  };

  // Listening from the start: the service's first words can come in the packet that says it is ready.
  socket.on("message", (data: unknown, binary: unknown) => {
    if (!ready || closed) return;
    if (binary === true) {
      if (Buffer.isBuffer(data)) events.audio(data);
      return;
    }
    const message = parse(data);
    if (message) hear(message);
  });
  const start = { type: "start", version: 1, ...input.setup };
  await untilReady(
    socket,
    (message) => {
      if (message.type !== "ready") return false;
      input.onFilter(message.filter !== false);
      ready = true;
      return true;
    },
    () => socket.send(JSON.stringify(start)),
  );
  // An error is always followed by a close; unheard, it would end the app.
  socket.on("error", () => {});
  socket.once("close", (code: number, reason: Buffer) => {
    if (closed) return;
    closed = true;
    events.closed("provider-closed", {
      ...socketClosed(code, reason),
      ...(hungUp ? { type: HUNG_UP } : {}),
    });
  });

  const live = () => !closed && socket.readyState === 1;
  const send = (message: unknown) => {
    if (live()) socket.send(JSON.stringify(message));
  };
  return {
    sendAudio(pcm) {
      if (live()) socket.send(pcm);
    },
    setCard: (note, cards) =>
      send({ type: "card", note: note ?? null, ...(cards === undefined ? {} : { cards }) }),
    sendResult: (id, text, speak) =>
      send({ type: "result", id, text, speak, outcome: outcomeOf(text) }),
    tellEarlier: (request, text, speak) => send({ type: "earlier", request, text, speak }),
    close() {
      if (closed) return;
      closed = true;
      socket.close();
    },
  };
}
