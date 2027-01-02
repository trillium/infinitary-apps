import { createHash, randomUUID } from "node:crypto";
import { appendFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type {
  ControlProfile,
  ModelSession,
  SessionEvent,
  SessionFactory,
  SessionResume,
  SessionSpec,
} from "../session/session";
import type { BoundTool } from "../session/tools";
import type { HostWork } from "./fork_crewWork";

/**
 * A conversation with no model behind it: each prompt is a script, and the turn
 * says that script's words at its pace and calls the tools it names. With it a
 * crew host (docs/helper/fork_crew-host.md), its link and its outbox run for
 * real with no account, no client and no allowance spent.
 */
export const turnScriptSchema = z.strictObject({
  /** How many words the turn says, one event each: "1 ", "2 " and on. */
  words: z.number().int().nonnegative().max(1_000_000),
  /** How long it waits before each word; with 0 it says them as fast as they are taken. */
  everyMs: z.number().int().nonnegative(),
  /** Tools it calls and waits for, each right before the word `at`. */
  calls: z
    .array(
      z.strictObject({
        at: z.number().int().positive(),
        tool: z.string(),
        args: z.record(z.string(), z.unknown()),
      }),
    )
    .optional(),
});
export type TurnScript = z.input<typeof turnScriptSchema>;

const CONTROL_PROFILE: ControlProfile = {
  steer: "native",
  interruptGranularity: "turn",
  quotaEvents: false,
  backgroundWork: "client",
  failureSignals: "typed",
};

/** Words said without giving the process a turn, with no wait between them. */
const WORDS_A_TURN = 64;

class ScriptedSession implements ModelSession {
  readonly controlProfile = CONTROL_PROFILE;
  private readonly listeners = new Set<(event: SessionEvent) => void>();
  private running: AbortController | undefined;
  private steered: string[] = [];

  constructor(
    readonly sessionId: string,
    private readonly spec: SessionSpec,
    private readonly file: string,
  ) {}

  resume(): SessionResume {
    return { backend: "claude", sessionId: this.sessionId };
  }

  /** None: its own file is no Claude record, which the readers of one would take it for. */
  recordPath(): undefined {
    return undefined;
  }

  modelRef() {
    return this.spec.model;
  }

  modelLabel(): undefined {
    return undefined;
  }

  reasoning(): undefined {
    return undefined;
  }

  isStreaming(): boolean {
    return this.running !== undefined;
  }

  subscribe(listener: (event: SessionEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async prompt(text: string, _images?: unknown, order?: string): Promise<void> {
    if (this.running) throw new Error("A scripted turn is already running.");
    const script = turnScriptSchema.parse(JSON.parse(text));
    const running = new AbortController();
    this.running = running;
    try {
      this.emit({ type: "request_started" });
      const textSha256 = createHash("sha256").update(text).digest("hex");
      this.emit({ type: "input_read", textSha256, ...(order ? { order } : {}) });
      const said = await this.say(script, running.signal);
      // The turn is over before anyone hears that it is, as a real session's is.
      this.running = undefined;
      await appendFile(this.file, `${JSON.stringify({ said })}\n`, { mode: 0o600 });
      // i18n-exempt: a scripted turn’s words, which no person reads
      this.emit({ type: "turn_closed", text: `Said ${said} words.` });
      this.emit({ type: "turn_end", taskId: this.spec.owner });
    } finally {
      this.running = undefined;
    }
  }

  async steer(text: string): Promise<void> {
    this.steered.push(text);
  }

  takeUndeliveredSteers(): string[] {
    return this.steered.splice(0);
  }

  setThinkingLevel(): void {}

  serveInstructions(): void {}

  takeRenewal(): undefined {
    return undefined;
  }

  servedState(): undefined {
    return undefined;
  }

  async abort(): Promise<void> {
    this.running?.abort();
  }

  async detach(): Promise<void> {
    // As a client that exits says of its background work.
    this.emit({ type: "background_work_changed", count: undefined });
  }

  dispose(): void {
    this.running?.abort();
    this.listeners.clear();
  }

  async closed(): Promise<void> {}

  /** Says the script's words until they are all said or the turn is stopped; how many it said. */
  private async say(
    { words, everyMs, calls = [] }: z.output<typeof turnScriptSchema>,
    stop: AbortSignal,
  ): Promise<number> {
    for (let word = 1; word <= words; word += 1) {
      if (everyMs > 0 || word % WORDS_A_TURN === 0) await pause(everyMs, stop);
      for (const call of calls) if (call.at === word && !stop.aborted) await this.call(call, stop);
      if (stop.aborted) return word - 1;
      this.emit({ type: "assistant_delta", taskId: this.spec.owner, text: `${word} ` });
    }
    return words;
  }

  private async call(
    { tool: toolName, args }: { tool: string; args: Record<string, unknown> },
    stop: AbortSignal,
  ): Promise<void> {
    const callId = randomUUID();
    const taskId = this.spec.owner;
    this.emit({ type: "tool_start", taskId, callId, toolName });
    const { tools, appCommands = [] } = this.spec;
    const tool = [...tools, ...appCommands].find((each: BoundTool) => each.name === toolName);
    const isError = tool
      ? await tool.run(args as never, stop).then(
          () => false,
          () => true,
        )
      : true;
    this.emit({ type: "tool_end", taskId, callId, toolName, isError });
  }

  private emit(event: SessionEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }
}

function pause(ms: number, stop: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      stop.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    stop.addEventListener("abort", done, { once: true });
  });
}

/** Served as Claude's, since an open names one of the real backends: the one whose sessions resume by an id. */
export const scriptedSessions: SessionFactory = {
  backend: "claude",
  controlProfile: CONTROL_PROFILE,
  open: async (spec) => {
    if (spec.shape.turns !== "rolling") throw new Error("A scripted conversation is a crewmate's.");
    const { dir, resume } = spec.shape.record;
    const id = resume?.backend === "claude" ? resume.sessionId : randomUUID();
    return new ScriptedSession(id, spec, join(dir, `${id}.scripted.jsonl`));
  },
};

/** The provider only a script's conversation names. */
const SCRIPTED = "script";
export const SCRIPTED_MODEL = { provider: SCRIPTED, id: SCRIPTED };

/** A host's work that plays scripts too, which a run of the developers alone asks for. */
export function withScripted(work: HostWork): HostWork {
  const { claude } = work.session.factories;
  const open: SessionFactory["open"] = (spec) => {
    const factory = spec.model?.provider === SCRIPTED ? scriptedSessions : claude;
    if (!factory) throw new Error("This crew host plays scripts alone.");
    return factory.open(spec);
  };
  return {
    ...work,
    session: {
      ...work.session,
      factories: { ...work.session.factories, claude: { ...(claude ?? scriptedSessions), open } },
      bind: async (binding, model) =>
        model?.provider === SCRIPTED
          ? { backend: "claude", accountId: SCRIPTED }
          : work.session.bind(binding, model),
    },
  };
}
