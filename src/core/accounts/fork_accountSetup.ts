import { randomBytes } from "node:crypto";
import type { AccountView } from "@shared/accounts";
import {
  type CustomApiAddress,
  type CustomApiConnectInput,
  type CustomApiConnectResult,
  type CustomApiView,
  type CustomCapabilityProfile,
  customDefaultCacheRetention,
  customExactProfile,
} from "@shared/customApi";
import { customCheckRetry, customChecksAtOnce, runCustomChecks } from "@shared/customCheckPool";
import {
  SETUP_MOVED,
  SETUP_OFF,
  type SetupAnswer,
  type SetupAsk,
  type SetupConnectionView,
  type SetupFailure,
  type SetupJobView,
  type SetupModel,
  type SetupModelView,
  type SetupOp,
  setupEnded,
  setupFailureWords,
  setupPreferRefusal,
} from "@shared/fork_accountSetup";
import type { AuthNotice, AuthPromptView, ProviderView } from "@shared/providers";
import { applySetupSettings } from "./fork_accountSettings";

/**
 * Fork: the jobs behind `infinitary-axi account` and a connected program's
 * `add_connection` (docs/helper/fork_account-commands.md). A job walks the
 * same requests Settings → Intelligence sends, in the same order, so a
 * connection it saves passed exactly what Save checks; it runs to its end
 * whatever becomes of the command that asked, and its view never holds a key.
 */

/** One request of the published contract, asked as whoever started the job. */
export type SetupRequest = <T = unknown>(channel: string, args: unknown[]) => Promise<T>;

export type AccountSetupDeps = {
  /** Whether Set up accounts, in the command's box in Settings, is on. */
  on: () => boolean;
};

/** What a job may do that its asker's place decides. */
export type SetupLimits = {
  /**
   * Plain HTTP to the public internet stays the person's own approval in
   * Settings, with its warning there, for a program; the command is the
   * person's own.
   */
  publicHttp: boolean;
};

export { SETUP_OFF };

/** What a job says it is doing, read beside its state. */
// i18n-exempt: answered by a terminal command and to a connected program, in English as every answer of the command is
const STEP = {
  address: "Reading the address",
  server: "Reaching the server",
  checkingSome: (some: number, all: number) => `Checking ${some} of ${all} models`,
  checkingOne: (model: string) => `Checking ${model}`,
  checking: "Checking the models",
  saving: "Saving",
  saved: "Saved",
  signingIn: "Signing in",
  signedIn: "Signed in",
};

/** How long a finished job's view stays readable. */
const KEPT_MS = 30 * 60_000;
/** The longest one read waits for news: inside the minute a command process is given. */
const WAIT_CEILING_MS = 45_000;
/** How long a cancel waits for the stopped work to say it ended. */
const CANCEL_WAIT_MS = 5_000;
/**
 * A provider that shows a sign-in link asks for the page's code in the same
 * breath, as two pushes in a row. An answer for a job that now waits on the
 * person holds back this long, so it carries the link and the step together.
 */
const SETTLE_MS = 150;

type Job = {
  view: SetupJobView;
  rev: number;
  endedAt?: number;
  waiters: Set<() => void>;
  abort: AbortController;
  /** A sign-in's step the job could not answer itself, waiting on `answer`. */
  answer?: (value: string) => void;
  /** Stops a sign-in at its waiting step, or every running one when none waits. */
  stop?: () => Promise<void>;
};

type ModelLine = CustomApiConnectInput["models"][number];
type ViewModel = CustomApiView["models"][number];

/** The line a saved model's view sends back: its input fields, never what a check found. */
function lineOf(model: ViewModel): ModelLine {
  return {
    id: model.id,
    context: model.context,
    output: model.output,
    ...(model.reasoningProfile !== undefined ? { reasoningProfile: model.reasoningProfile } : {}),
    ...(model.reasoningChoice !== undefined ? { reasoningChoice: model.reasoningChoice } : {}),
    ...(model.cacheRetention !== undefined ? { cacheRetention: model.cacheRetention } : {}),
    ...(model.name !== undefined ? { name: model.name } : {}),
    ...(model.cost !== undefined ? { cost: model.cost } : {}),
    ...(model.providerName !== undefined ? { providerName: model.providerName } : {}),
    ...(model.input !== undefined ? { input: model.input } : {}),
    ...(model.statedReasoning !== undefined ? { statedReasoning: model.statedReasoning } : {}),
    ...(model.requestFields !== undefined ? { requestFields: model.requestFields } : {}),
    ...(model.compaction !== undefined ? { compaction: model.compaction } : {}),
  };
}

/** A new line as the form adds one: its exact catalog profile, or Find when checking. */
function newLine(
  model: SetupModel,
  protocol: CustomApiView["protocol"],
  profiles: readonly CustomCapabilityProfile[],
): ModelLine {
  const reasoningProfile = customExactProfile(profiles, protocol, model.id);
  return {
    id: model.id,
    context: model.context ?? 0,
    output: model.output ?? 0,
    ...(reasoningProfile ? { reasoningProfile } : { reasoningChoice: "find" as const }),
    cacheRetention: customDefaultCacheRetention(protocol),
  };
}

function modelView(model: ViewModel, state: SetupModelView["state"]): SetupModelView {
  return {
    id: model.id,
    context: model.context,
    output: model.output,
    state,
    ...(state === "checked" && model.readsPictures ? { readsPictures: true as const } : {}),
  };
}

function connectionView(view: CustomApiView, address: string): SetupConnectionView {
  return {
    ...(view.accountId ? { account: view.accountId } : {}),
    name: view.label,
    address,
    network: view.mode,
    protocol: view.protocol,
    ...(address.startsWith("http:") ? { unencrypted: true as const } : {}),
    ...(view.ollama ? { ollama: true as const } : {}),
    key: view.keyPresent || view.tokenCommand ? "sent" : "none",
    models: view.models.map((model) => modelView(model, model.checked ? "checked" : "waiting")),
  };
}

export class AccountSetup {
  private readonly jobs = new Map<string, Job>();

  private readonly listeners = new Set<(channel: string, payload: unknown) => void>();

  constructor(private readonly deps: AccountSetupDeps) {}

  /** The app's pushes, handed on from the core's start (`startConnectorBindings`): a sign-in's steps arrive as `inf:auth:prompt` and `inf:auth:notice`. */
  readonly heard = (channel: string, payload: unknown): void => {
    for (const listener of [...this.listeners]) listener(channel, payload);
  };

  private subscribe(listener: (channel: string, payload: unknown) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * One ask of the contract's request for the jobs or of a program's tool. Each answer waits up
   * to `waitMs` for the job to end or to need the person, so a quick job
   * answers whole and a long one is read on with its revision.
   */
  async handle(op: SetupOp, request: SetupRequest, limits: SetupLimits): Promise<SetupAnswer> {
    // Off, nothing starts and no step is answered; a job that already runs can still be read and stopped.
    if (!this.deps.on() && op.do !== "read" && op.do !== "cancel") throw new Error(SETUP_OFF);
    this.forget();
    if (op.do === "start") return this.news(this.start(op.ask, request, limits), -1, op.waitMs);
    const job = this.jobs.get(op.job);
    if (!job)
      throw new Error(`No job ${op.job}: it ended more than half an hour ago, or never ran.`);
    if (op.do === "cancel") {
      if (!setupEnded(job.view)) {
        job.abort.abort();
        await job.stop?.();
      }
      return this.news(job, job.rev, CANCEL_WAIT_MS, true);
    }
    if (op.do === "answer") {
      if (!job.answer) throw new Error("This job waits on no answer now.");
      const seen = job.rev;
      const answer = job.answer;
      job.answer = undefined;
      answer(op.value);
      return this.news(job, seen, op.waitMs);
    }
    return this.news(job, op.after ?? -1, op.waitMs);
  }

  /**
   * The job's view once it has ended, or waits on the person with news past
   * `seen`, or the wait is over; `endOnly` waits for its end alone.
   */
  private news(
    job: Job,
    seen: number,
    waitMs: number | undefined,
    endOnly = false,
  ): Promise<SetupAnswer> {
    const ms = Math.max(0, Math.min(WAIT_CEILING_MS, Number(waitMs) || 0));
    const now = (): SetupAnswer => ({ view: job.view, rev: job.rev });
    const ended = () => setupEnded(job.view);
    const waits = () => !endOnly && job.view.state === "waiting" && job.rev > seen;
    if (ended() || ms === 0) return Promise.resolve(now());
    return new Promise((resolve) => {
      let settle: ReturnType<typeof setTimeout> | undefined;
      const done = () => {
        clearTimeout(timer);
        clearTimeout(settle);
        job.waiters.delete(check);
        resolve(now());
      };
      const check = () => {
        if (ended()) return done();
        if (!waits() || settle) return;
        settle = setTimeout(done, Math.min(SETTLE_MS, ms));
        settle.unref?.();
      };
      const timer = setTimeout(done, ms);
      timer.unref?.();
      job.waiters.add(check);
      check();
    });
  }

  private forget(): void {
    const now = Date.now();
    for (const [id, job] of this.jobs)
      if (job.endedAt !== undefined && now - job.endedAt > KEPT_MS) this.jobs.delete(id);
  }

  private start(ask: SetupAsk, request: SetupRequest, limits: SetupLimits): Job {
    const job: Job = {
      view: { job: randomBytes(6).toString("hex"), kind: ask.kind, state: "running", step: "" },
      rev: 0,
      waiters: new Set(),
      abort: new AbortController(),
    };
    this.jobs.set(job.view.job, job);
    const work =
      ask.kind === "sign-in"
        ? this.signIn(job, ask, request)
        : this.custom(job, ask, request, limits);
    void work
      .catch((error: unknown) => {
        this.set(job, {
          state: job.abort.signal.aborted ? "stopped" : "failed",
          failure: {
            stage: ask.kind === "sign-in" ? "sign-in" : "save",
            words: error instanceof Error ? error.message : String(error),
          },
        });
      })
      .finally(() => {
        job.endedAt = Date.now();
        job.answer = undefined;
        job.stop = undefined;
        if (!setupEnded(job.view)) this.set(job, { state: "failed" });
      });
    return job;
  }

  private set(job: Job, change: Partial<SetupJobView>): void {
    job.view = { ...job.view, ...change };
    job.rev += 1;
    for (const wake of [...job.waiters]) wake();
  }

  /** Add, edit or test one custom connection, as the form's Save does. */
  private async custom(
    job: Job,
    ask: Exclude<SetupAsk, { kind: "sign-in" }>,
    request: SetupRequest,
    limits: SetupLimits,
  ): Promise<void> {
    const saved =
      ask.kind === "add"
        ? undefined
        : (await request<CustomApiView[]>("inf:accounts:custom:list", [])).find(
            (one) => one.accountId === ask.account,
          );
    if (ask.kind !== "add" && !saved)
      throw new Error(`No custom connection ${ask.account} on this computer.`);
    if (saved?.file || saved?.home)
      throw new Error(
        `${saved.label} follows ${saved.file ? "the connection file" : "another computer's connection"}, which decides its settings.`,
      );
    if (ask.kind === "edit" && ask.prefer !== undefined) {
      const account = (await request<AccountView[]>("inf:accounts:list", [])).find(
        (one) => one.id === ask.account,
      );
      const refusal = setupPreferRefusal(account, saved?.label ?? ask.account, ask);
      if (refusal) throw new Error(refusal);
    }
    const protocol = (ask.kind === "test" ? undefined : ask.protocol) ?? saved?.protocol;
    const baseUrl = (ask.kind === "test" ? undefined : ask.baseUrl) ?? saved?.baseUrl;
    if (!protocol || !baseUrl) throw new Error("A connection needs an address and a protocol.");
    const keyed =
      ask.kind === "test"
        ? Boolean(saved?.keyPresent)
        : ask.key !== undefined ||
          (ask.kind === "edit" && !ask.noKey && Boolean(saved?.keyPresent));
    const where = { address: baseUrl, keyed, listed: false };
    const fail = (failure: Omit<SetupFailure, "words">) => {
      this.set(job, {
        state: "failed",
        saved: false,
        failure: { ...failure, words: setupFailureWords(failure, where) },
      });
    };

    this.set(job, { step: STEP.address });
    const read = await request<CustomApiAddress>("inf:accounts:custom:address", [baseUrl]);
    if (!read.destination || read.failure) {
      return fail({
        stage: "address",
        category: read.failure ?? "address",
        ...(read.suggestion ? { suggestion: read.suggestion } : {}),
        ...(read.answers?.length
          ? { answers: read.answers.map((one) => `${one.address} (${one.kind})`) }
          : {}),
      });
    }
    where.address = read.destination;
    const http = read.destination.startsWith("http:");
    // A saved connection's plain HTTP was approved for its address when it was saved.
    const httpApproved =
      ask.kind === "test" || (saved?.baseUrl === read.destination && ask.kind === "edit")
        ? true
        : ask.allowHttp && (limits.publicHttp || read.network !== "public");
    if (http && !httpApproved) return fail({ stage: "address", category: "plain-http" });
    if (ask.kind === "edit" && saved && saved.baseUrl !== read.destination) {
      const moved = saved.headers.some((header) => header.secret)
        ? SETUP_MOVED.header(saved.label)
        : saved.keyPresent && ask.key === undefined && !ask.noKey
          ? SETUP_MOVED.key(read.destination)
          : undefined;
      if (moved)
        return this.set(job, {
          state: "failed",
          saved: false,
          failure: { stage: "address", words: moved },
        });
    }

    const profiles =
      ask.kind === "test"
        ? []
        : await request<CustomCapabilityProfile[]>("inf:accounts:custom:profiles", []);
    const lines = new Map<string, ModelLine>(
      (saved?.models ?? []).map((model) => [model.id, lineOf(model)]),
    );
    if (ask.kind === "edit") for (const id of ask.removeModels) lines.delete(id);
    if (ask.kind !== "test")
      for (const model of ask.models) {
        const before = lines.get(model.id);
        lines.set(
          model.id,
          before
            ? {
                ...before,
                ...(model.context !== undefined ? { context: model.context } : {}),
                ...(model.output !== undefined ? { output: model.output } : {}),
              }
            : newLine(model, protocol, profiles),
        );
      }
    const sameAddress = saved?.baseUrl === read.destination;
    const input: CustomApiConnectInput = {
      label: (ask.kind === "test" ? undefined : ask.name) ?? saved?.label ?? "",
      baseUrl,
      protocol,
      // An empty key at the same address keeps the saved one; the owner refuses it elsewhere.
      key: (ask.kind === "test" ? undefined : ask.key) ?? "",
      noKey:
        ask.kind === "add"
          ? ask.key === undefined
          : ask.kind === "edit" && (ask.noKey || ask.key !== undefined)
            ? ask.noKey === true
            : Boolean(saved?.noKey),
      ...(saved?.tokenCommand && !(ask.kind === "edit" && (ask.key !== undefined || ask.noKey))
        ? { tokenCommand: saved.tokenCommand }
        : {}),
      ...(saved?.allowanceReader && saved.tokenCommand
        ? { allowanceReader: saved.allowanceReader }
        : {}),
      // A secret header's empty value keeps the saved one, at the same address.
      headers: (saved?.headers ?? []).map((header) => ({
        name: header.name,
        value: header.value ?? "",
        secret: header.secret,
      })),
      approvedDestination: read.destination,
      unencryptedLocalApproved: http,
      ...(saved?.certificates.length && sameAddress
        ? {
            certificates: {
              pem: "",
              fingerprints: saved.certificates.map((one) => one.fingerprint),
            },
            useExistingCertificates: true,
          }
        : {}),
      allowStorageDefault: Boolean(saved?.allowStorageDefault) && protocol === "openai-responses",
      storageApproved: Boolean(saved?.allowStorageDefault) && protocol === "openai-responses",
      ...(saved?.addressException && sameAddress ? { addressException: read.destination } : {}),
      ...(saved?.compaction ? { compaction: saved.compaction } : {}),
      models: [...lines.values()],
      ...(saved?.accountId ? { replaceAccountId: saved.accountId } : {}),
    };
    if (input.models.length === 0) throw new Error("A connection needs at least one model.");

    this.set(job, { step: STEP.server });
    const result = await request<CustomApiConnectResult>("inf:accounts:custom:connect", [input]);
    const draft = result.view;
    const draftId = draft?.draftId;
    const drop = async () => {
      if (draftId) await request("inf:accounts:custom:cancel", [draftId]).catch(() => undefined);
    };
    job.stop = drop;
    where.listed = Boolean(result.listed);
    // A server with no model list still saves: its models' checks tell.
    const noList = result.failure?.stage === "list" && result.failure.category === "not-found";
    if (result.failure && !(noList && draft)) {
      await drop();
      return fail({
        stage: result.failure.stage === "list" ? "model-list" : "address",
        category: result.failure.category,
        ...(result.failure.suggestion ? { suggestion: result.failure.suggestion } : {}),
        ...(result.failure.ollama ? { ollama: result.failure.ollama } : {}),
      });
    }
    if (!draft || !draftId) return fail({ stage: "address", category: "malformed" });

    const connection = connectionView(draft, read.destination);
    const wanted = ask.kind === "test" && ask.models.length > 0 ? new Set(ask.models) : null;
    for (const id of wanted ?? [])
      if (!draft.models.some((model) => model.id === id)) {
        await drop();
        throw new Error(`${draft.label} has no model ${id}.`);
      }
    const publish = (step: string) => this.set(job, { step, connection: { ...connection } });
    const mark = (id: string, next: SetupModelView) => {
      connection.models = connection.models.map((model) => (model.id === id ? next : model));
    };
    const toCheck: ViewModel[] = [];
    let failed = false;
    for (const model of draft.models) {
      if (wanted && !wanted.has(model.id)) continue;
      // An Ollama server's model takes its sizes from the prepared model during its check.
      if (!draft.ollama && (!model.context || !model.output)) {
        failed = true;
        const failure = {
          stage: "model-check" as const,
          model: model.id,
          category: "sizes" as const,
        };
        mark(model.id, {
          ...modelView(model, "failed"),
          failure: { ...failure, words: setupFailureWords(failure, where) },
        });
        // A test proves each model now, whatever an earlier check kept.
      } else if (ask.kind === "test" || !model.checked) toCheck.push(model);
    }
    publish(STEP.checkingSome(toCheck.length, draft.models.length));

    let latest = draft;
    await runCustomChecks<ViewModel, { after?: ViewModel; failure?: SetupFailure }>(toCheck, {
      atOnce: customChecksAtOnce(draft.mode),
      signal: job.abort.signal,
      check: async (model) => {
        mark(model.id, modelView(model, "checking"));
        publish(STEP.checkingOne(model.id));
        const checked = await request<CustomApiView>("inf:accounts:custom:check", [
          draftId,
          model.id,
        ]);
        latest = checked;
        const after = checked.models.find((one) => one.id === model.id);
        if (after?.checked) return { result: { after } };
        const facts: Omit<SetupFailure, "words"> = {
          stage: "model-check",
          model: model.id,
          category: after?.category ?? "malformed",
          ...(after?.status !== undefined ? { status: after.status } : {}),
          ...(after?.reason ? { reason: after.reason } : {}),
          ...(after?.timedOutAt ? { timedOutAt: after.timedOutAt } : {}),
          ...(after?.ollama ? { ollama: after.ollama } : {}),
          ...(after?.incompatibleReply ? { reply: after.incompatibleReply } : {}),
        };
        const category = after?.category ?? "malformed";
        return {
          result: { after, failure: { ...facts, words: setupFailureWords(facts, where) } },
          retry: customCheckRetry({ category, retryAfterMs: after?.retryAfterMs }),
          // The address or the key is at fault, so the other models would fail the same way.
          stop: STOPS_EVERY_CHECK.has(category) || (category === "not-found" && !where.listed),
        };
      },
      finished: (model, { after, failure }) => {
        if (failure) failed = true;
        mark(
          model.id,
          failure
            ? { ...modelView(after ?? model, "failed"), failure }
            : modelView(after ?? model, "checked"),
        );
        publish(STEP.checking);
      },
    });
    if (job.abort.signal.aborted) {
      await drop();
      return this.set(job, { state: "stopped", saved: false, connection: { ...connection } });
    }
    // A check a stopping failure left unstarted is not a pass.
    const unchecked = connection.models.filter(
      (model) => (!wanted || wanted.has(model.id)) && model.state !== "checked",
    );
    if (failed || unchecked.length > 0) {
      await drop();
      const first = connection.models.find((model) => model.failure)?.failure;
      return this.set(job, {
        state: "failed",
        saved: false,
        connection: { ...connection },
        ...(first ? { failure: first } : {}),
      });
    }
    if (ask.kind === "test") {
      // A test proves the connection as it stands and changes nothing saved.
      await drop();
      for (const model of latest.models)
        if (!wanted || wanted.has(model.id)) mark(model.id, modelView(model, "checked"));
      return this.set(job, { state: "done", saved: false, connection: { ...connection } });
    }

    publish(STEP.saving);
    let kept: CustomApiView;
    try {
      kept = await request<CustomApiView>("inf:accounts:custom:save", [draftId, false]);
    } catch (error) {
      await drop();
      // The owner's refusal says what passes, such as waiting for the connection's requests to end.
      return this.set(job, {
        state: "failed",
        saved: false,
        connection: { ...connection },
        failure: { stage: "save", words: error instanceof Error ? error.message : String(error) },
      });
    }
    job.stop = undefined;
    const beside = saved?.accountId && kept.accountId !== saved.accountId;
    const ended = {
      saved: true,
      connection: connectionView(kept, read.destination),
      ...(beside ? { savedBeside: saved.accountId } : {}),
    };
    const applied: string[] = [];
    if (ask.kind === "edit" && kept.accountId) {
      // A connection saved beside the old one starts with no preference, so there is none to clear on it.
      const { prefer, ...rest } = ask;
      const settings = beside && prefer === false ? rest : ask;
      try {
        await applySetupSettings(request, kept.accountId, settings, applied);
      } catch (error) {
        // i18n-exempt: answered by a terminal command and to a connected program, in English as every answer of the command is
        return this.set(job, {
          state: "failed",
          ...ended,
          ...(applied.length > 0 ? { applied } : {}),
          failure: {
            stage: "save",
            words: `The connection was saved, and a setting given with it was not: ${error instanceof Error ? error.message : String(error)}`,
          },
        });
      }
    }
    this.set(job, {
      state: "done",
      step: STEP.saved,
      ...ended,
      ...(applied.length > 0 ? { applied } : {}),
    });
  }

  /** One provider's own sign-in, its steps answered from what was given or left for the person. */
  private async signIn(
    job: Job,
    ask: Extract<SetupAsk, { kind: "sign-in" }>,
    request: SetupRequest,
  ): Promise<void> {
    const providers = await request<ProviderView[]>("inf:auth:providers", []);
    const provider = providers.find((one) => one.id === ask.provider);
    if (!provider) throw new Error(`No provider ${ask.provider}.`);
    if (provider.authTypes.length === 0)
      throw new Error(
        provider.unavailable?.detail ?? `${provider.name} cannot be signed in to now.`,
      );
    const type =
      ask.key !== undefined && provider.authTypes.includes("api_key")
        ? "api_key"
        : provider.authTypes.includes("oauth")
          ? "oauth"
          : "api_key";
    let key = ask.key;
    const answers = [...ask.answers];
    const signIn: NonNullable<SetupJobView["signIn"]> = { provider: provider.name };
    const publish = (state: SetupJobView["state"], step: string) =>
      this.set(job, { state, step, signIn: { ...signIn } });
    const reply = (promptId: string, value: string | null) =>
      request("inf:auth:prompt-reply", [promptId, value]).catch(() => undefined);
    let asked: string | undefined;
    const off = this.subscribe((channel, payload) => {
      if (channel === "inf:auth:notice") {
        const notice = payload as AuthNotice;
        if (notice.providerId !== ask.provider) return;
        if (notice.url) signIn.link = notice.url;
        if (notice.userCode) signIn.code = notice.userCode;
        signIn.message = notice.message;
        const waits = notice.kind === "auth_url" || notice.kind === "device_code";
        publish(waits ? "waiting" : job.view.state, notice.message);
        return;
      }
      if (channel !== "inf:auth:prompt") return;
      const prompt = payload as AuthPromptView;
      if (prompt.providerId !== ask.provider) return;
      asked = prompt.promptId;
      const given =
        prompt.kind === "secret"
          ? key
          : prompt.kind === "manual_code"
            ? undefined
            : prompt.kind === "select"
              ? optionOf(prompt, answers[0])
              : answers[0];
      if (given !== undefined) {
        if (prompt.kind === "secret") key = undefined;
        else answers.shift();
        asked = undefined;
        void reply(prompt.promptId, given);
        return;
      }
      signIn.prompt = {
        id: prompt.promptId,
        kind: prompt.kind,
        message: prompt.message,
        ...(prompt.options
          ? { options: prompt.options.map(({ id, label }) => ({ id, label })) }
          : {}),
      };
      job.answer = (value) => {
        const chosen = prompt.kind === "select" ? (optionOf(prompt, value) ?? value) : value;
        signIn.prompt = undefined;
        asked = undefined;
        publish("running", STEP.signingIn);
        void reply(prompt.promptId, chosen);
      };
      publish("waiting", prompt.message);
    });
    job.stop = async () => {
      // A waiting step's refusal ends this sign-in alone; with none, the app stops its running ones.
      if (asked) await reply(asked, null);
      else await request("inf:auth:cancel", []).catch(() => undefined);
    };
    publish("running", STEP.signingIn);
    try {
      const added = await request<AccountView | { signInId: string }>("inf:accounts:add", [
        ask.provider,
        type,
        ...(ask.enterpriseHost ? [{ enterpriseHost: ask.enterpriseHost }] : []),
      ]);
      if (!("id" in added)) throw new Error("The sign-in started on another computer.");
      signIn.account = { id: added.id, name: added.label };
      signIn.prompt = undefined;
      publish("done", STEP.signedIn);
    } finally {
      off();
    }
  }
}

/** A failure of the address or the key: every other model would fail the same way. */
const STOPS_EVERY_CHECK: ReadonlySet<string> = new Set([
  "network",
  "certificate",
  "redirect",
  "key-rejected",
  "access-refused",
  "credential",
  "destination",
  "address",
]);

/** A select step's option by its id or its label; undefined when the answer is neither. */
function optionOf(prompt: AuthPromptView, answer: string | undefined): string | undefined {
  if (answer === undefined) return undefined;
  const wanted = answer.trim().toLowerCase();
  return prompt.options?.find(
    (option) => option.id.toLowerCase() === wanted || option.label.toLowerCase() === wanted,
  )?.id;
}
