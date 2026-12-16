import { createHash } from "node:crypto";
import { join } from "node:path";
import type { CutOff } from "@shared/authFailure";
import { HERE } from "@shared/deviceNames";
import * as m from "@shared/i18n/messages.generated";
import { OPENCODE_FREE_PROVIDER_ID } from "@shared/opencode";
import { AcpError, AcpTimeout, isRecord } from "../acp/acpConnection";
import { acpCrewInstructions, acpPromptBlocks } from "../acp/acpPrompt";
import {
  contentText,
  modelChoiceOf,
  type OfferedModel,
  toolNameOf,
  versionAtLeast,
  versionOf,
} from "../acp/acpReading";
import { AcpToolServer } from "../acp/acpToolServer";
import { hostEnv } from "../hostEnv";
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
import { claimStagingFolder, type StagingFolder } from "../session/stagingFolders";
import type { BoundTool } from "../session/tools";
import { openOpencodeConnection } from "./acpWords";
import { resolveOpencodeExecutable } from "./opencodeExecutable";
import { freeLimitResetAt } from "./opencodeFreeLimit";
import { openCodeFolder, opencodeLaunchEnv, writeOpenCodeConfig } from "./opencodeIsolation";
import { bareOpenCodeModelId, isAllowedOpenCodeModel, wireOpenCodeModelId } from "./opencodeModels";
import { clearSavedSignIns } from "./opencodeSignIns";

/** The oldest OpenCode this backend runs. */
export const OPENCODE_OLDEST = [2, 5, 1] as const;

/** How long a cancel may take before the program is stopped. */
const CANCEL_MS = 10_000;

/** How long initialize and session/new may take. */
const OPEN_WAIT_MS = 20_000;

const ACP_PROTOCOL_VERSION = 1;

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
  onCutOff?: (accountId: string, cutOff: CutOff) => void;
  onOffered?: (accountId: string, models: readonly OfferedModel[]) => void;
  /** The home the person's own instructions and skills are read from; this user's by default. */
  home?: string;
  cancelMs?: number;
};

type Running = {
  kind: "running";
  text: string;
  started: Set<string>;
  ended: Set<string>;
  read: boolean;
  failure?: string;
  cutOff?: CutOff;
};

type Turn = { kind: "idle" } | Running;

/**
 * One crewmate conversation on the person's installed OpenCode
 * (docs/opencode-client.md). Sets and confirms the allowed model on every
 * open. A model or child-session update that names another model ends the
 * turn. A free-limit error becomes a typed spent reading for that model.
 */
export class OpenCodeSession implements ModelSession {
  readonly controlProfile = OPENCODE_CONTROL_PROFILE;
  private id: string | undefined;
  private modelId: string | undefined;
  private acp: ReturnType<typeof openOpencodeConnection> | undefined;
  private readonly toolServer: AcpToolServer;
  private readonly listeners = new Set<(event: SessionEvent) => void>();
  private turn: Turn = { kind: "idle" };
  private readonly undelivered: string[] = [];
  private disposed = false;
  private closedPromise: Promise<void> = Promise.resolve();
  private served: ServedInstructions | undefined;
  /** Whether the conversation holds the current instructions already. */
  private instructionsHeld = false;
  private staging: StagingFolder | undefined;
  private runbookSkills: { name: string; dir: string }[] = [];

  private constructor(
    private readonly spec: SessionSpec,
    private readonly deps: OpenCodeSessionDeps,
  ) {
    this.toolServer = new AcpToolServer(spec.tools, servedTool);
    this.served = spec.instructions.served;
  }

  static async open(spec: SessionSpec, deps: OpenCodeSessionDeps): Promise<OpenCodeSession> {
    if (spec.shape.turns !== "rolling") {
      throw new Error(m.accountsOpenCodeNoModel());
    }
    const modelId = spec.model?.id;
    if (!modelId || !isAllowedOpenCodeModel(modelId)) {
      throw new Error(m.accountsOpenCodeNotAllowed({ model: modelId ?? "" }));
    }
    const session = new OpenCodeSession(spec, deps);
    try {
      await session.attach(modelId);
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
    return undefined;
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

  async prompt(text: string, images?: SessionImage[], order?: string): Promise<void> {
    if (this.turn.kind === "running") {
      this.undelivered.push(text);
      return;
    }
    const acp = this.acp;
    const sessionId = this.id;
    if (!acp || !sessionId) throw new Error(m.accountsOpenCodeStopped());
    const turn: Running = {
      kind: "running",
      text: "",
      started: new Set(),
      ended: new Set(),
      read: false,
    };
    this.turn = turn;
    this.emit({
      type: "input_read",
      textSha256: createHash("sha256").update(text).digest("hex"),
      ...(order ? { order } : {}),
    });
    try {
      const lead = this.instructionsHeld ? undefined : this.instructions();
      await acp.request("session/prompt", {
        sessionId,
        prompt: [...(lead ? [{ type: "text", text: lead }] : []), ...acpPromptBlocks(text, images)],
      });
      this.instructionsHeld = true;
      if (turn.failure) {
        this.emit({
          type: "turn_failed",
          taskId: this.spec.owner,
          error: turn.failure,
          ...(turn.cutOff ? { cutOff: turn.cutOff } : {}),
        });
        return;
      }
      this.emit({ type: "turn_closed", text: turn.text || undefined });
    } catch (caught) {
      const resetAt = freeLimitResetAt(caught, this.deps.now?.() ?? Date.now());
      if (resetAt !== undefined && this.modelId) {
        const model = bareOpenCodeModelId(this.modelId);
        const cutOff: CutOff = { class: "no_headroom", model, resetsAt: resetAt };
        if (this.spec.binding.backend === "opencode") {
          this.deps.onCutOff?.(this.spec.binding.accountId, cutOff);
        }
        this.emit({
          type: "turn_failed",
          taskId: this.spec.owner,
          error: m.accountsOpenCodeFreeLimit({ model }),
          cutOff,
        });
        return;
      }
      const words =
        caught instanceof AcpTimeout || caught instanceof AcpError
          ? caught.message
          : m.accountsOpenCodeStopped();
      this.emit({ type: "turn_failed", taskId: this.spec.owner, error: words });
    } finally {
      this.turn = { kind: "idle" };
    }
  }

  async steer(text: string): Promise<void> {
    this.undelivered.push(text);
  }

  takeUndeliveredSteers(): string[] {
    return this.undelivered.splice(0);
  }

  setThinkingLevel(_level: ThinkingLevel): void {}

  reasoning(): undefined {
    return undefined;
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
    const acp = this.acp;
    const sessionId = this.id;
    if (this.turn.kind === "running" && failure) this.turn.failure = failure;
    if (!acp || !sessionId) return;
    acp.notify("session/cancel", { sessionId });
    // OpenCode's cancel has no typed deadline. Stop the program if the turn
    // is still running when the deadline passes.
    await new Promise((resolve) => setTimeout(resolve, this.deps.cancelMs ?? CANCEL_MS));
    if (this.turn.kind === "running") await acp.close(500);
  }

  async detach(): Promise<void> {
    await this.acp?.close(500);
    this.acp = undefined;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    void this.acp?.close(500);
    void this.toolServer.stop();
    this.staging?.release();
  }

  closed(): Promise<void> {
    return this.closedPromise;
  }

  private async attach(modelId: string): Promise<void> {
    if (this.spec.shape.turns !== "rolling") return;
    const record = this.spec.shape.record;
    await this.stageSkills(record.dir);
    const folder = openCodeFolder(record.dir);
    writeOpenCodeConfig(folder, modelId);
    const base = this.deps.env?.() ?? hostEnv();
    const env = opencodeLaunchEnv(base, folder);
    const program = (this.deps.program ?? defaultOpenCodeProgram)(env);
    if (!program) throw new Error(m.accountsOpenCodeMissing({ here: HERE.this }));
    const wait = this.deps.openWaitMs ?? OPEN_WAIT_MS;
    await clearSavedSignIns({ folder, program, env, cwd: this.spec.cwd, waitMs: wait });
    const address = await this.toolServer.start();
    const acp = openOpencodeConnection(
      {
        command: program.command,
        args: program.args,
        cwd: this.spec.cwd,
        env,
      },
      (method, params) => this.answerRequest(method, params),
    );
    this.acp = acp;
    this.closedPromise = acp.closed();
    acp.onNotification((method, params) => this.onNotification(method, params));
    const info = await acp.request(
      "initialize",
      {
        protocolVersion: ACP_PROTOCOL_VERSION,
        clientCapabilities: {
          fs: { readTextFile: false, writeTextFile: false },
          terminal: false,
        },
        clientInfo: { name: "infinitary", version: this.deps.clientVersion ?? "0" },
      },
      wait,
    );
    const agentInfo = isRecord(info) && isRecord(info.agentInfo) ? info.agentInfo : {};
    const version = versionOf(agentInfo.version);
    if (!version || !versionAtLeast(version, OPENCODE_OLDEST)) {
      throw new Error(
        m.accountsOpenCodeTooOld({ here: HERE.this, version: OPENCODE_OLDEST.join(".") }),
      );
    }
    const mcpServers = [{ type: "http", ...address }];
    const cwd = this.spec.cwd;
    const capabilities =
      isRecord(info) && isRecord(info.agentCapabilities) ? info.agentCapabilities : {};
    const reopen =
      record.resume?.backend === "opencode" &&
      isRecord(capabilities.sessionCapabilities) &&
      isRecord(capabilities.sessionCapabilities.resume)
        ? record.resume.sessionId
        : undefined;
    let opened: unknown;
    let sessionId = "";
    if (reopen) {
      try {
        opened = await acp.request("session/resume", { sessionId: reopen, cwd, mcpServers }, wait);
        sessionId = reopen;
      } catch (caught) {
        // A conversation the database no longer holds starts over.
        if (!(caught instanceof AcpError)) throw caught;
      }
    }
    if (!sessionId) {
      opened = await acp.request("session/new", { cwd, mcpServers }, wait);
      sessionId = isRecord(opened) && typeof opened.sessionId === "string" ? opened.sessionId : "";
    }
    const choice = modelChoiceOf(opened);
    if (!sessionId) throw new Error(m.accountsOpenCodeStopped());
    this.id = sessionId;
    if (this.spec.binding.backend === "opencode") {
      this.deps.onOffered?.(this.spec.binding.accountId, choice.offered);
    }
    const wire = wireOpenCodeModelId(modelId);
    const set = await acp.request(
      "session/set_config_option",
      { sessionId, configId: choice.configId ?? "model", value: wire },
      wait,
    );
    const confirmed = modelChoiceOf(set).current ?? modelChoiceOf(opened).current;
    if (confirmed !== wire || !isAllowedOpenCodeModel(confirmed)) {
      throw new Error(m.accountsOpenCodeUnconfirmed());
    }
    this.modelId = confirmed;
    this.emit({
      type: "model_served",
      model: { provider: OPENCODE_FREE_PROVIDER_ID, id: bareOpenCodeModelId(confirmed) },
    });
  }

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
  private async stageSkills(recordDir: string): Promise<void> {
    const skills = this.spec.runbookSkills;
    if (!skills || skills.length === 0) return;
    this.staging = await claimStagingFolder(recordDir);
    this.runbookSkills = await stageRunbookSkills(skills, join(this.staging.dir, "runbook-skills"));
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

  private onNotification(method: string, params: unknown): void {
    if (method !== "session/update" || !isRecord(params)) return;
    if (params.sessionId !== this.id) return;
    const update = isRecord(params.update) ? params.update : undefined;
    if (!update) return;
    if (this.namesAnotherModel(update)) {
      const named = this.namedModel(update) ?? "";
      this.endForOther(named);
      return;
    }
    if (this.turn.kind !== "running") return;
    const taskId = this.spec.owner;
    const own = new Set(this.spec.tools.map((tool) => tool.name));
    switch (update.sessionUpdate) {
      case "agent_message_chunk": {
        const text = contentText(update.content);
        if (!text) return;
        this.turn.text += text;
        this.emit({ type: "assistant_delta", taskId, text });
        return;
      }
      case "agent_thought_chunk": {
        const text = contentText(update.content);
        if (!text) return;
        this.emit({ type: "thinking_delta", taskId, text });
        return;
      }
      case "tool_call":
      case "tool_call_update": {
        const callId = typeof update.toolCallId === "string" ? update.toolCallId : "";
        if (!callId) return;
        if (!this.turn.started.has(callId) && update.sessionUpdate === "tool_call") {
          this.turn.started.add(callId);
          this.emit({ type: "tool_start", taskId, callId, toolName: toolNameOf(update, own) });
        }
        if (
          (update.status === "completed" || update.status === "failed") &&
          !this.turn.ended.has(callId)
        ) {
          this.turn.ended.add(callId);
          this.emit({
            type: "tool_end",
            taskId,
            callId,
            toolName: toolNameOf(update, own),
            isError: update.status === "failed",
          });
        }
        return;
      }
      default:
        return;
    }
  }

  /** A model or child-session update that names a model other than the confirmed one. */
  private namesAnotherModel(update: Record<string, unknown>): boolean {
    const named = this.namedModel(update);
    // Before the model is confirmed there is nothing to differ from.
    if (!named || !this.modelId) return false;
    return bareOpenCodeModelId(named) !== bareOpenCodeModelId(this.modelId);
  }

  private namedModel(update: Record<string, unknown>): string | undefined {
    const kind = typeof update.sessionUpdate === "string" ? update.sessionUpdate : "";
    const fromChoice = modelChoiceOf({ configOptions: update.configOptions }).current;
    const direct =
      stringField(update, "modelId") ??
      stringField(update, "currentValue") ??
      stringField(update, "model");
    const child = childModel(update);
    if (
      kind === "config_option_update" ||
      kind === "current_model_update" ||
      kind === "session_info_update" ||
      kind.includes("child")
    ) {
      return fromChoice ?? child ?? direct;
    }
    return child;
  }

  private endForOther(named: string): void {
    const words = m.accountsOpenCodeOtherModel({ model: named });
    if (this.turn.kind === "running") {
      this.turn.failure = words;
    }
    void this.abort(words);
  }

  private emit(event: SessionEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}

function servedTool(tool: BoundTool) {
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: tool.parameters as { type: "object" },
  };
}

function stringField(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === "string" && value ? value : undefined;
}

function childModel(update: Record<string, unknown>): string | undefined {
  const lists = [update.childSessions, update.childSession, update.children];
  for (const list of lists) {
    const rows = Array.isArray(list) ? list : list ? [list] : [];
    for (const row of rows) {
      if (!isRecord(row)) continue;
      const model =
        stringField(row, "model") ??
        stringField(row, "modelId") ??
        stringField(row, "currentValue");
      if (model) return model;
    }
  }
  return undefined;
}

/** A program check's folder lives beside the account store, not a task record. */
export function programCheckFolder(accountDir: string): string {
  return join(accountDir, "program-check");
}
