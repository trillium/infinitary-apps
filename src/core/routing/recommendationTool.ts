import { spawn } from "node:child_process";
import {
  parseRecommendation,
  RECOMMENDATION_EVERY_MS,
  RECOMMENDATION_MAX_BYTES,
  RECOMMENDATION_TIMEOUT_MS,
  type RecommendationAnswer,
  type RecommendationOutcomes,
  type RecommendationRequest,
  type RecommendationToolSetting,
  recommendationToolProblem,
} from "@shared/recommendationTool";
import { hostEnv } from "../hostEnv";

/**
 * The person's Recommendation tool (docs/use-when.md, "Asking my tool"): one
 * ask per provider at most every 30 seconds, answered within 2 seconds, kept
 * at the home so every computer's pick reads the same answer. A tool that
 * is silent, slow or failing leaves an answer of that kind, never an error,
 * so the pick falls back to its usual ranking and says why.
 */
export class RecommendationTool {
  private readonly answers = new Map<string, RecommendationAnswer>();
  private readonly asking = new Map<string, Promise<RecommendationAnswer>>();
  private kept = "";

  constructor(
    private readonly options: {
      setting: () => RecommendationToolSetting;
      now: () => number;
    },
  ) {}

  /** The saved setting; a change forgets every answer kept for the old one. */
  private current(): RecommendationToolSetting {
    const setting = this.options.setting();
    const signature = JSON.stringify(setting);
    if (signature !== this.kept) {
      this.kept = signature;
      this.answers.clear();
    }
    return setting;
  }

  /** Whether a tool is set; with none, no pick asks and no condition can hold. */
  configured(): boolean {
    return this.current().kind !== "none";
  }

  /** How the newest answer for each provider went; empty while no tool is set. */
  outcomes(): RecommendationOutcomes {
    this.current();
    return Object.fromEntries(
      [...this.answers].map(([provider, answer]) => [provider, answer.outcome]),
    );
  }

  /** The newest answer for a provider, however old; undefined before any ask. */
  last(provider: string): RecommendationAnswer | undefined {
    this.current();
    return this.answers.get(provider);
  }

  /**
   * The answer to use for a pick: the last one while it is under 30 seconds
   * old, else a fresh ask. Undefined when no tool is set.
   */
  async ask(
    provider: string,
    request: RecommendationRequest,
  ): Promise<RecommendationAnswer | undefined> {
    const setting = this.current();
    if (setting.kind === "none") return undefined;
    const held = this.answers.get(provider);
    const now = this.options.now();
    if (held && now - held.at < RECOMMENDATION_EVERY_MS) return held;
    const running = this.asking.get(provider);
    if (running) return running;
    const started = this.run(setting, request).finally(() => this.asking.delete(provider));
    this.asking.set(provider, started);
    const answer = await started;
    // A setting changed during the ask leaves its answer to the old tool unkept.
    if (JSON.stringify(this.options.setting()) === this.kept) this.answers.set(provider, answer);
    return answer;
  }

  private async run(
    setting: Exclude<RecommendationToolSetting, { kind: "none" }>,
    request: RecommendationRequest,
  ): Promise<RecommendationAnswer> {
    const at = this.options.now();
    if (recommendationToolProblem(setting)) return { at, outcome: "refused" };
    const body = JSON.stringify(request);
    const read =
      setting.kind === "http"
        ? await askAddress(setting.url, body)
        : await askCommand(setting.path, body);
    if (read.outcome !== "text") return { at, outcome: read.outcome };
    if (read.text.trim() === "") return { at, outcome: "silent" };
    const order = parseRecommendation(read.text);
    return order ? { at, outcome: "answered", order } : { at, outcome: "failed" };
  }
}

type Read = { outcome: "text"; text: string } | { outcome: "slow" | "failed" };

async function askAddress(url: string, body: string): Promise<Read> {
  const signal = AbortSignal.timeout(RECOMMENDATION_TIMEOUT_MS);
  try {
    // A redirect could carry the request from https to plain http, so none is followed.
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body,
      redirect: "error",
      signal,
    });
    if (!response.ok) return { outcome: "failed" };
    const text = await readCapped(response, signal);
    return text === undefined ? { outcome: "failed" } : { outcome: "text", text };
  } catch {
    return signal.aborted ? { outcome: "slow" } : { outcome: "failed" };
  }
}

async function readCapped(response: Response, signal: AbortSignal): Promise<string | undefined> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  const stop = () => void reader.cancel().catch(() => {});
  signal.addEventListener("abort", stop, { once: true });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > RECOMMENDATION_MAX_BYTES) {
        stop();
        return undefined;
      }
      chunks.push(value);
    }
  } finally {
    signal.removeEventListener("abort", stop);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Runs the program with no shell and no arguments, the request on its standard input. */
function askCommand(path: string, body: string): Promise<Read> {
  return new Promise((resolve) => {
    let out = "";
    let size = 0;
    let settled = false;
    let slow = false;
    const settle = (read: Read) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(read);
    };
    const child = (() => {
      try {
        return spawn(path, [], { env: hostEnv(), shell: false, stdio: ["pipe", "pipe", "ignore"] });
      } catch {
        return undefined;
      }
    })();
    if (!child) return resolve({ outcome: "failed" });
    const timer = setTimeout(() => {
      slow = true;
      child.kill("SIGKILL");
    }, RECOMMENDATION_TIMEOUT_MS);
    child.on("error", () => settle({ outcome: "failed" }));
    child.stdin.on("error", () => {});
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.byteLength;
      if (size > RECOMMENDATION_MAX_BYTES) {
        child.kill("SIGKILL");
        settle({ outcome: "failed" });
        return;
      }
      out += chunk.toString("utf8");
    });
    child.on("close", (code) => {
      if (slow) return settle({ outcome: "slow" });
      settle(code === 0 ? { outcome: "text", text: out } : { outcome: "failed" });
    });
    child.stdin.end(body);
  });
}
