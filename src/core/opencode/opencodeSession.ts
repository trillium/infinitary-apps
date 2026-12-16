import { createHash } from "node:crypto";
import { join } from "node:path";
import type { ShellAuditBody } from "@shared/auditEvents";
import type { CutOff } from "@shared/authFailure";
import { HERE } from "@shared/deviceNames";
import type { FmUsage } from "@shared/events";
import * as m from "@shared/i18n/messages.generated";
import { OPENCODE_FREE_PROVIDER_ID } from "@shared/opencode";
import type { Reasoning } from "@shared/reasoning";
import { type AcpConnection, AcpError, isRecord } from "../acp/acpConnection";
import { acpCrewInstructions, acpPromptBlocks } from "../acp/acpPrompt";
import {
  contentText,
  modelChoiceOf,
  type OfferedModel,
  openingThinking,
  thinkingChoiceOf,
  toolArgsOf,
  toolNameOf,
  toolResultText,
  updatedModelChoice,
  usageOf,
} from "../acp/acpReading";
import { AcpToolServer } from "../acp/acpToolServer";
import { AntigravityRecord } from "../antigravity/antigravityRecord";
import { hostEnv, withTaskShell } from "../hostEnv";
import type { ServedInstructions } from "../orchestrator/seat";
import { stageRunbookSkills } from "../runbooks/runbooks";
import type {
  ModelSession,
  SessionEvent,
  SessionImage,
  SessionResume,
  SessionSpec,
  ThinkingLevel,
} from "../session/session";
import { ShellCalls } from "../session/shellCalls";
import { claimStagingFolder, type StagingFolder } from "../session/stagingFolders";
import type { BoundTool } from "../session/tools";
import { openOpencodeConnection, startOpencode } from "./acpWords";
import { resolveOpencodeExecutable } from "./opencodeExecutable";
import { freeLimitResetAt } from "./opencodeFreeLimit";
import { openCodeFolder, opencodeLaunchEnv, writeOpenCodeConfig } from "./opencodeIsolation";
import { bareOpenCodeModelId, isAllowedOpenCodeModel, wireOpenCodeModelId } from "./opencodeModels";
import { clearSavedSignIns } from "./opencodeSignIns";

/** How long a cancel may take before the program is stopped. */
const CANCEL_MS = 10_000;

/** How long each exchange that opens a conversation may take. */
const OPEN_WAIT_MS = 20_000;

/** The session update field a child session's words carry (OpenCode 2.5.1). */
const CHILD_SESSION_META = "opencode/child-session";

export const OPENCODE_CONTROL_PROFILE = {
  steer: "followup-queue",
  interruptGranularity: "process",
  quotaEvents: false,
  backgroundWork: "client",
  failureSignals: "typed",
} as const;

export type OpenCodeProgram = (
  env: NodeJS.ProcessEnv,
) => { command: string; args: string[] } | undefined;

export const defaultOpenCodeProgram: OpenCodeProgram = (env) => {
  const command = resolveOpencodeExecutable(env);
  return command ? { command, args: ["acp"] } : undefined;
};

export type OpenCodeSessionDeps = {
  program?: OpenCodeProgram;
  env?: () => NodeJS.ProcessEnv;
  clientVersion?: string;
  openWaitMs?: number;
  now?: () => number;
  onOffered?: (accountId: string, models: readonly OfferedModel[]) => void;
  /** The home the person's own instructions and skills are read from; this user's by default. */
  home?: string;
  cancelMs?: number;
};

type Live = { acp: AcpConnection; sessionId: string };

/** An attachment still setting the model, for the updates that arrive meanwhile. */
type Starting = { acp: AcpConnection; sessionId?: string; confirmed?: string; other?: string };

type Running = {
  kind: "running";
  resolve: () => void;
  text: string;
  images?: SessionImage[];
  order?: string;
  read: boolean;
  /** Asked to stop; with words, the turn reports them as its failure. */
  cancel?: { cut?: string };
  /** Calls seen, by id: the name their start told, and whether the record holds them. */
  calls: Map<string, { name: string; args: Record<string, unknown>; recorded: boolean }>;
};

type Turn = { kind: "idle" } | Running;

type Ending = {
  usage?: FmUsage;
  error?: string;
  cutOff?: CutOff;
  cancelled?: boolean;
  length?: boolean;
};

/**
 * One crewmate conversation on the person's installed OpenCode
 * (docs/opencode-client.md). Sets and confirms the allowed model on every
 * open. A model update that names another model, or any child session, ends
 * the turn and stops the program. A free-limit error becomes a typed spent
 * reading for the account.
 */
export class OpenCodeSession implements ModelSession {
  readonly controlProfile = OPENCODE_CONTROL_PROFILE;
  private id: string | undefined;
  private resumeId: string | undefined;
  private live: Live | undefined;
  private attaching: Promise<Live> | undefined;
  private starting: Starting | undefined;
  private record: AntigravityRecord | undefined;
  private modelId: string | undefined;
  private opened: Reasoning | undefined;
  private readonly toolServer: AcpToolServer;
  private readonly listeners = new Set<(event: SessionEvent) => void>();
  private turn: Turn = { kind: "idle" };
  private readonly undelivered: string[] = [];
  private afterSettle: (() => void)[] = [];
  private disposed = false;
  private readonly retirement: { promise: Promise<void>; resolve: () => void };
  private served: ServedInstructions | undefined;
  /** Whether the conversation holds the current instructions already. */
  private instructionsHeld = false;
  private staging: StagingFolder | undefined;
  private runbookSkills: { name: string; dir: string }[] = [];
  /** The shell commands the program runs for the agent, for the audit stream alone. */
  private readonly shells: ShellCalls;

  private constructor(
    private readonly spec: SessionSpec,
    private readonly recordDir: string,
    private readonly wanted: string,
    private readonly deps: OpenCodeSessionDeps,
  ) {
    this.toolServer = new AcpToolServer(spec.tools, servedTool);
    this.shells = new ShellCalls({ workingCopy: spec.cwd });
    this.served = spec.instructions.served;
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    this.retirement = { promise, resolve };
  }

  static async open(spec: SessionSpec, deps: OpenCodeSessionDeps): Promise<OpenCodeSession> {
    if (spec.shape.turns !== "rolling") {
      throw new Error(m.accountsOpenCodeNoModel());
    }
    const modelId = spec.model?.id;
    if (!modelId || !isAllowedOpenCodeModel(modelId)) {
      throw new Error(m.accountsOpenCodeNotAllowed({ model: modelId ?? "" }));
    }
    const record = spec.shape.record;
    const session = new OpenCodeSession(spec, record.dir, modelId, deps);
    session.resumeId = record.resume?.backend === "opencode" ? record.resume.sessionId : undefined;
    try {
      await session.stageSkills();
      await session.attach();
    } catch (caught) {
      session.dispose();
      throw caught;
    }
    return session;
  }

  get sessionId(): string {
    return this.id ?? "";
  }

  resume(): SessionResume | undefined {
    return this.id ? { backend: "opencode", sessionId: this.id } : undefined;
  }

  recordPath(): string | undefined {
    return this.record?.path;
  }

  modelRef(): { provider: string; id: string } | undefined {
    return this.modelId
      ? { provider: OPENCODE_FREE_PROVIDER_ID, id: bareOpenCodeModelId(this.modelId) }
      : undefined;
  }

  modelLabel(): string | undefined {
    return this.modelId ? bareOpenCodeModelId(this.modelId) : undefined;
  }

  isStreaming(): boolean {
    return this.turn.kind === "running";
  }

  subscribe(listener: (event: SessionEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  shellCommands(listener: (body: ShellAuditBody) => void): () => void {
    return this.shells.listen(listener);
  }

  prompt(text: string, images?: SessionImage[], order?: string): Promise<void> {
    if (this.disposed) return Promise.reject(new Error(m.accountsOpenCodeStopped()));
    if (this.turn.kind === "running") {
      this.undelivered.push(text);
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const turn: Running = {
        kind: "running",
        resolve,
        text,
        ...(images?.length ? { images } : {}),
        ...(order ? { order } : {}),
        read: false,
        calls: new Map(),
      };
      this.turn = turn;
      void this.run(turn);
    });
  }

  async steer(text: string): Promise<void> {
    this.undelivered.push(text);
  }

  takeUndeliveredSteers(): string[] {
    return this.undelivered.splice(0);
  }

  setThinkingLevel(_level: ThinkingLevel): void {}

  reasoning(): Reasoning | undefined {
    return this.opened;
  }

  serveInstructions(instructions: ServedInstructions): void {
    if (instructions.sha === this.served?.sha) return;
    this.served = instructions;
    this.instructionsHeld = false;
  }

  takeRenewal(): undefined {
    return undefined;
  }

  servedState(): undefined {
    return undefined;
  }

  async abort(failure?: string): Promise<void> {
    const turn = this.turn;
    if (turn.kind !== "running") return;
    turn.cancel = { cut: failure ?? turn.cancel?.cut };
    const live = this.live;
    if (!live) return;
    live.acp.notify("session/cancel", { sessionId: live.sessionId });
    const timer = setTimeout(() => {
      // The program did not end the turn: stop it, and its exit ends the turn.
      if (this.turn === turn && this.live === live) void live.acp.close(500);
    }, this.deps.cancelMs ?? CANCEL_MS);
    timer.unref?.();
  }

  async detach(): Promise<void> {
    if (this.isStreaming()) await new Promise<void>((done) => this.afterSettle.push(done));
    const live = this.live;
    this.live = undefined;
    await live?.acp.close(500);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.shells.close();
    const turn = this.turn;
    if (turn.kind === "running") this.finish(turn, { error: m.accountsOpenCodeStopped() });
    const live = this.live;
    this.live = undefined;
    void (async () => {
      await this.starting?.acp.close(500);
      await this.attaching?.catch(() => undefined);
      await Promise.all([live?.acp.close(500), this.live?.acp.close(500), this.toolServer.stop()]);
      this.staging?.release();
      this.retirement.resolve();
    })();
  }

  closed(): Promise<void> {
    return this.retirement.promise;
  }

  // ---- the program ------------------------------------------------------------

  private attach(): Promise<Live> {
    if (this.live) return Promise.resolve(this.live);
    this.attaching ??= this.connect().finally(() => {
      this.attaching = undefined;
    });
    return this.attaching;
  }

  private async connect(): Promise<Live> {
    const folder = openCodeFolder(this.recordDir);
    writeOpenCodeConfig(folder, this.wanted);
    const base = withTaskShell(this.deps.env?.() ?? hostEnv(), this.spec.shell);
    const env = opencodeLaunchEnv(base, folder);
    const program = (this.deps.program ?? defaultOpenCodeProgram)(env);
    if (!program) throw new Error(m.accountsOpenCodeMissing({ here: HERE.this }));
    const wait = this.deps.openWaitMs ?? OPEN_WAIT_MS;
    const cwd = this.spec.cwd;
    const clientVersion = this.deps.clientVersion;
    await clearSavedSignIns({ folder, program, env, cwd, clientVersion, waitMs: wait });
    const address = await this.toolServer.start();
    const acp = openOpencodeConnection(
      { command: program.command, args: program.args, cwd, env },
      (method, params) => this.answerRequest(method, params),
    );
    acp.onNotification((method, params) => this.onNotification(acp, method, params));
    acp.onExit(() => this.onExit(acp));
    const starting: Starting = { acp };
    this.starting = starting;
    try {
      return await this.handshake(starting, [{ type: "http", ...address }], wait);
    } catch (caught) {
      await acp.close(500);
      throw caught;
    } finally {
      this.starting = undefined;
    }
  }

  private async handshake(starting: Starting, mcpServers: unknown[], wait: number): Promise<Live> {
    const { acp } = starting;
    const cwd = this.spec.cwd;
    const info = await startOpencode(acp, this.deps.clientVersion, wait);
    const capabilities = isRecord(info.agentCapabilities) ? info.agentCapabilities : {};
    const reopen = this.resumeId ?? this.id;
    let opened: unknown;
    let sessionId = "";
    if (
      reopen &&
      isRecord(capabilities.sessionCapabilities) &&
      isRecord(capabilities.sessionCapabilities.resume)
    ) {
      try {
        opened = await acp.request(
          "session/resume",
          { sessionId: reopen, cwd, mcpServers },
          wait,
          (reply) => this.noteOffered(reply),
        );
        sessionId = reopen;
      } catch (caught) {
        // A conversation the database no longer holds starts over.
        if (!(caught instanceof AcpError)) throw caught;
      }
    }
    // A reopened conversation gets the instructions again on its next prompt
    // when this session never sent them.
    if (!sessionId) {
      opened = await acp.request("session/new", { cwd, mcpServers }, wait, (reply) =>
        this.noteOffered(reply),
      );
      sessionId = isRecord(opened) && typeof opened.sessionId === "string" ? opened.sessionId : "";
      this.instructionsHeld = false;
    }
    if (!sessionId) throw new Error(m.accountsOpenCodeStopped());
    starting.sessionId = sessionId;
    const choice = modelChoiceOf(opened);
    const wire = wireOpenCodeModelId(this.wanted);
    let answer = await acp.request(
      "session/set_config_option",
      { sessionId, configId: choice.configId ?? "model", value: wire },
      wait,
      // Heard in line order, so a model update after it is never missed.
      (reply) => {
        this.noteOffered(reply);
        starting.confirmed = modelChoiceOf(reply).current;
      },
    );
    if (starting.confirmed !== wire) throw new Error(m.accountsOpenCodeUnconfirmed());
    const levels = thinkingChoiceOf(answer);
    const thinking = openingThinking(
      levels,
      this.spec.thinking.level,
      this.spec.thinking.quick === true,
    );
    if (levels && thinking.value !== undefined) {
      answer = await acp.request(
        "session/set_config_option",
        { sessionId, configId: levels.configId, value: thinking.value },
        wait,
        (reply) => this.noteOffered(reply),
      );
      if ((modelChoiceOf(answer).current ?? wire) !== wire) {
        throw new Error(m.accountsOpenCodeUnconfirmed());
      }
    }
    if (starting.other !== undefined) throw new Error(otherModelWords(starting.other));
    if (this.disposed) throw new Error(m.accountsOpenCodeStopped());
    // No await from here to `this.live`: the model confirmed above is the one
    // the next prompt runs on.
    this.opened = thinking.reasoning;
    this.modelId = wire;
    this.resumeId = undefined;
    if (this.id !== sessionId || !this.record) {
      this.id = sessionId;
      this.record = new AntigravityRecord(
        AntigravityRecord.pathIn(this.recordDir, sessionId),
        sessionId,
        cwd,
        this.deps.now,
      );
    }
    if (this.spec.shape.turns === "rolling") this.record.stamp(this.spec.shape.record.stamp);
    const live: Live = { acp, sessionId };
    this.live = live;
    this.emit({
      type: "model_served",
      model: { provider: OPENCODE_FREE_PROVIDER_ID, id: bareOpenCodeModelId(wire) },
    });
    return live;
  }

  /**
   * Takes the model list from any answer or update that carries one, in line
   * order: a program's first list can be short of what it offers next.
   */
  private noteOffered(response: unknown): void {
    const { offered } = modelChoiceOf(response);
    if (offered.length > 0 && this.spec.binding.backend === "opencode") {
      this.deps.onOffered?.(this.spec.binding.accountId, offered);
    }
  }

  private async answerRequest(method: string, params: unknown): Promise<unknown> {
    if (method === "session/request_permission" && isRecord(params)) {
      const options = Array.isArray(params.options) ? params.options.filter(isRecord) : [];
      // Once before always: a remembered grant could write the person's
      // OpenCode settings, which this isolation does not own.
      const pick =
        options.find((option) => option.kind === "allow_once") ??
        options.find((option) => option.kind === "allow_always");
      return pick && typeof pick.optionId === "string"
        ? { outcome: { outcome: "selected", optionId: pick.optionId } }
        : { outcome: { outcome: "cancelled" } };
    }
    // i18n-exempt: an error answered to the program, never shown
    throw new AcpError(-32601, `Infinitary does not answer ${method}.`);
  }

  private onExit(acp: AcpConnection): void {
    if (this.live?.acp !== acp) return;
    this.live = undefined;
    const turn = this.turn;
    if (turn.kind === "running") this.finish(turn, { error: acp.stoppedText() });
  }

  private onNotification(acp: AcpConnection, method: string, params: unknown): void {
    if (method !== "session/update" || !isRecord(params)) return;
    const update = isRecord(params.update) ? params.update : undefined;
    if (!update) return;
    if (this.starting?.acp === acp || this.live?.acp === acp) {
      if (update.sessionUpdate === "config_option_update") this.noteOffered(update);
    }
    const starting = this.starting;
    if (starting?.acp === acp) {
      // Before the model is confirmed there is nothing to differ from.
      const named = updatedModelChoice(update)?.current;
      if (starting.confirmed && named && params.sessionId === starting.sessionId) {
        if (named !== starting.confirmed) starting.other = named;
      }
      return;
    }
    const live = this.live;
    if (live?.acp !== acp || params.sessionId !== live.sessionId) return;
    const meta = isRecord(update._meta) ? update._meta : {};
    // A child session names no model, and the tool that starts one is denied,
    // so none can be checked against the list.
    if (meta[CHILD_SESSION_META] !== undefined) {
      this.stopForModel(m.accountsOpenCodeHelperSession());
      return;
    }
    const named = updatedModelChoice(update)?.current;
    if (named && named !== this.modelId) {
      this.stopForModel(otherModelWords(named));
      return;
    }
    const turn = this.turn;
    if (turn.kind !== "running" || !this.record) return;
    const taskId = this.spec.owner;
    switch (update.sessionUpdate) {
      case "agent_message_chunk": {
        const text = contentText(update.content);
        if (!text) return;
        this.read(turn);
        this.record.text(text);
        this.emit({ type: "assistant_delta", taskId, text });
        return;
      }
      case "agent_thought_chunk": {
        const text = contentText(update.content);
        if (!text) return;
        this.read(turn);
        this.record.thinking(text);
        this.emit({ type: "thinking_delta", taskId, text });
        return;
      }
      case "tool_call":
      case "tool_call_update": {
        this.onToolCall(turn, update);
        return;
      }
      default:
        return;
    }
  }

  private onToolCall(turn: Running, update: Record<string, unknown>): void {
    const callId = typeof update.toolCallId === "string" ? update.toolCallId : "";
    const record = this.record;
    if (!callId || !record) return;
    const taskId = this.spec.owner;
    let call = turn.calls.get(callId);
    if (!call) {
      if (update.sessionUpdate !== "tool_call") return;
      this.read(turn);
      const own = new Set(this.spec.tools.map((tool) => tool.name));
      call = { name: toolNameOf(update, own), args: {}, recorded: false };
      turn.calls.set(callId, call);
      this.emit({ type: "tool_start", taskId, callId, toolName: call.name });
    }
    // The program names a call before its arguments are whole; they arrive
    // with a later update.
    const args = toolArgsOf(update);
    if (Object.keys(args).length > 0) call.args = args;
    this.auditShell(callId, update, call.args);
    if (update.status !== "completed" && update.status !== "failed") return;
    if (call.recorded) return;
    call.recorded = true;
    const isError = update.status === "failed";
    record.toolCall(callId, call.name, call.args);
    record.toolResult(callId, toolResultText(update), isError);
    this.emit({ type: "tool_end", taskId, callId, toolName: call.name, isError });
    this.emit({ type: "request_started" });
  }

  /** An `execute` call as a shell command: reported once, when it completes or fails. */
  private auditShell(
    callId: string,
    update: Record<string, unknown>,
    args: Record<string, unknown>,
  ): void {
    if (update.kind === "execute" && typeof args.command === "string") {
      const cwd = typeof args.workdir === "string" ? args.workdir : args.cwd;
      this.shells.started(callId, {
        command: args.command,
        ...(typeof args.description === "string" ? { description: args.description } : {}),
        ...(typeof cwd === "string" ? { cwd } : {}),
      });
    }
    if (update.status !== "completed" && update.status !== "failed") return;
    const answer = shellAnswer(update);
    if (answer) this.shells.answered(callId, answer);
    this.shells.ended(callId, update.status === "failed");
  }

  /** Work never goes on off the list: the turn ends and the program stops. */
  private stopForModel(words: string): void {
    const live = this.live;
    this.live = undefined;
    const turn = this.turn;
    if (turn.kind === "running") this.finish(turn, { error: words });
    void live?.acp.close(500);
  }

  // ---- a turn -----------------------------------------------------------------

  private async run(turn: Running): Promise<void> {
    let live: Live | undefined;
    try {
      live = await this.attach();
      if (this.turn !== turn) return;
      if (turn.cancel) {
        this.finish(turn, { cancelled: true });
        return;
      }
      const lead = this.instructionsHeld ? undefined : this.instructions();
      this.emit({ type: "request_started" });
      const answer = await live.acp.request("session/prompt", {
        sessionId: live.sessionId,
        prompt: [
          ...(lead ? [{ type: "text", text: lead }] : []),
          ...acpPromptBlocks(turn.text, turn.images),
        ],
      });
      this.instructionsHeld = true;
      if (this.turn === turn) this.settle(turn, answer);
    } catch (caught) {
      if (this.turn === turn) this.fail(turn, caught, live);
    }
  }

  /** Ends a turn on the program's answer to its prompt. */
  private settle(turn: Running, answer: unknown): void {
    const stop = isRecord(answer) ? answer.stopReason : undefined;
    const usage = usageOf(answer);
    if (stop === "cancelled") {
      this.finish(turn, { usage, cancelled: true });
      return;
    }
    this.read(turn);
    if (stop === "end_turn") {
      this.finish(turn, { usage });
      return;
    }
    this.finish(turn, {
      usage,
      // i18n-exempt: the protocol's own stop reason
      error: m.accountsOpenCodeTurnEnded({ reason: String(stop ?? "unknown") }),
      length: true,
    });
  }

  private fail(turn: Running, caught: unknown, live: Live | undefined): void {
    const resetAt = freeLimitResetAt(caught, this.deps.now?.() ?? Date.now());
    if (resetAt !== undefined && this.modelId) {
      const model = bareOpenCodeModelId(this.modelId);
      // No model on the cut-off: the free models appear to share one limit,
      // so the whole account rests (docs/opencode-client.md).
      this.finish(turn, {
        error: m.accountsOpenCodeFreeLimit({ model }),
        cutOff: { class: "no_headroom", resetsAt: resetAt },
      });
      return;
    }
    const words =
      live && !live.acp.alive
        ? live.acp.stoppedText()
        : caught instanceof Error
          ? caught.message
          : m.accountsOpenCodeStopped();
    this.finish(turn, { error: words });
  }

  /** One exit for a turn: its record, its failure if any, its end and its closing words. */
  private finish(turn: Running, ending: Ending): void {
    if (this.turn !== turn) return;
    this.turn = { kind: "idle" };
    // The host's own cut is the turn's end, whatever the program answered
    // while its cancel was on the way.
    const cut = turn.cancel?.cut;
    const cancelled = cut !== undefined || ending.cancelled === true;
    const failure = cut ?? (cancelled ? undefined : ending.error);
    const taskId = this.spec.owner;
    const text = this.record?.openText().trim() || undefined;
    this.record?.end(
      cancelled ? "aborted" : ending.length ? "length" : failure ? "error" : "stop",
      this.modelRef(),
      failure,
    );
    if (failure !== undefined) {
      this.emit({
        type: "turn_failed",
        taskId,
        error: failure,
        ...(ending.cutOff && cut === undefined ? { cutOff: ending.cutOff } : {}),
      });
    }
    this.emit({ type: "turn_end", taskId, ...(ending.usage ? { usage: ending.usage } : {}) });
    this.emit({ type: "turn_closed", ...(failure === undefined && text ? { text } : {}) });
    turn.resolve();
    const waiting = this.afterSettle;
    this.afterSettle = [];
    for (const done of waiting) done();
  }

  /** The model answered the turn's prompt: its record entry is written, and its read told. */
  private read(turn: Running): void {
    if (turn.read) return;
    turn.read = true;
    const entry = this.record?.user(turn.text, turn.images);
    this.emit({
      type: "input_read",
      textSha256: createHash("sha256").update(turn.text).digest("hex"),
      ...(entry && this.id ? { entry: `id:${this.id}/${entry}` } : {}),
      ...(turn.order ? { order: turn.order } : {}),
    });
  }

  // ---- instructions -----------------------------------------------------------

  private instructions(): string {
    return acpCrewInstructions({
      spec: this.spec,
      served: this.served?.text,
      notes: [],
      home: this.deps.home,
      runbookSkills: this.runbookSkills,
    });
  }

  /** The runbook skills the instructions name, written beside the task's record. */
  private async stageSkills(): Promise<void> {
    const skills = this.spec.runbookSkills;
    if (!skills || skills.length === 0) return;
    this.staging = await claimStagingFolder(this.recordDir);
    this.runbookSkills = await stageRunbookSkills(skills, join(this.staging.dir, "runbook-skills"));
  }

  private emit(event: SessionEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}

/** What an `execute` call's answer says of how the shell ended, as 2.5.1 words it. */
function shellAnswer(
  update: Record<string, unknown>,
): { exitCode: number | null } | { jobId: string } | undefined {
  const raw = isRecord(update.rawOutput) ? update.rawOutput : {};
  const meta = isRecord(raw.metadata) ? raw.metadata : {};
  if (meta.status === "running" && typeof meta.shellID === "string") return { jobId: meta.shellID };
  if (typeof meta.exit === "number") return { exitCode: meta.exit };
  // A command a signal or a limit ended names no exit code, and did not succeed.
  if (meta.signal !== undefined || meta.killed || meta.timeout) return { exitCode: null };
  return undefined;
}

function otherModelWords(model: string): string {
  return m.accountsOpenCodeOtherModel({ model });
}

function servedTool(tool: BoundTool) {
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: tool.parameters as { type: "object" },
  };
}
