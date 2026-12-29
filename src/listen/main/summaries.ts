import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { claudeEnvFor, resolveClaudeExecutable } from "@core/claude/claudeCli";
import { hostEnv } from "@core/hostEnv";
import { MOST_POINTS, modelText, outlinePoints } from "../shared/points";
import type { ListenPoints } from "../shared/view";

/**
 * A card's spoken points (docs/listen.md, "What it says"): condensed by the
 * Claude client the first time a card opens and kept in Listen's own
 * folder, so a card is never condensed twice; read from the card's own
 * outline whenever the client is missing, fails or takes too long. The
 * agents write their cards as they always have and do nothing for this.
 */

/** Raise it when the instructions below change, so every kept summary is condensed again. */
const INSTRUCTIONS_VERSION = 1;
/** The most cards kept; the oldest go first. */
const KEPT_MOST = 300;
/** How long one condensing may take before the outline speaks instead. */
export const CONDENSE_TIMEOUT_MS = 30_000;
/** The longest point kept from the model's answer. */
const POINT_CHARS = 320;

/** Condenses a card's words into spoken points; undefined when it could not. */
export type Condense = (text: string, language: string) => Promise<string[] | undefined>;

type Kept = { points: string[]; at: number };

/** A card waiting for its turn at the client. */
type Waiting = {
  key: string;
  text: string;
  language: string;
  outline: () => ListenPoints;
  done: (points: ListenPoints) => void;
  answer: Promise<ListenPoints>;
};

export class Summaries {
  private kept: Record<string, Kept> = {};
  private loaded = false;
  /** The card at the client now, and its answer. */
  private running: { key: string; answer: Promise<ListenPoints> } | undefined;
  /**
   * The one card waiting for the client: the newest asked, which is the card
   * shown now. A card paged past before its turn answers with its outline,
   * which the window drops as it shows another card, and is condensed when
   * it is shown again; so paging through cards starts one client after the
   * one already running, never one per card.
   */
  private waiting: Waiting | undefined;
  /** Cards the model failed on in this run, which the outline speaks until Listen starts again. */
  private readonly failed = new Set<string>();

  constructor(
    private readonly file: string,
    private readonly condense: Condense | undefined,
    private readonly now: () => number = Date.now,
  ) {}

  /** The card's points: kept, condensed now, or its outline. */
  pointsOf(
    card: { title: string; body: string },
    buttons: string[],
    language: string,
  ): Promise<ListenPoints> {
    this.load();
    const key = createHash("sha256")
      .update(JSON.stringify([INSTRUCTIONS_VERSION, language, card.title, card.body]))
      .digest("hex");
    const kept = this.kept[key];
    if (kept) return Promise.resolve({ points: kept.points, source: "model" });
    const outline = (): ListenPoints => ({ points: outlinePoints(card.body), source: "outline" });
    if (!this.condense || this.failed.has(key)) return Promise.resolve(outline());
    if (this.running?.key === key) return this.running.answer;
    if (this.waiting?.key === key) return this.waiting.answer;
    const passed = this.waiting;
    let done: (points: ListenPoints) => void = () => {};
    const answer = new Promise<ListenPoints>((resolve) => {
      done = resolve;
    });
    this.waiting = { key, text: modelText(card, buttons), language, outline, done, answer };
    passed?.done(passed.outline());
    this.next();
    return answer;
  }

  /** Hands the waiting card to the client once no other card is there. */
  private next(): void {
    const turn = this.waiting;
    const condense = this.condense;
    if (this.running || !turn || !condense) return;
    this.waiting = undefined;
    const answer = condense(turn.text, turn.language)
      .catch(() => undefined)
      .then((points): ListenPoints => {
        if (!points) {
          this.failed.add(turn.key);
          return turn.outline();
        }
        this.keep(turn.key, points);
        return { points, source: "model" };
      })
      .finally(() => {
        this.running = undefined;
        this.next();
      });
    this.running = { key: turn.key, answer };
    void answer.then(turn.done);
  }

  private load(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const read = JSON.parse(readFileSync(this.file, "utf8")) as unknown;
      if (read && typeof read === "object") this.kept = read as Record<string, Kept>;
    } catch {
      // No file yet, or one Listen cannot read: it condenses again and writes a new one.
      this.kept = {};
    }
  }

  private keep(key: string, points: string[]): void {
    this.kept[key] = { points, at: this.now() };
    const keys = Object.keys(this.kept);
    if (keys.length > KEPT_MOST)
      for (const old of keys
        .sort((a, b) => (this.kept[a]?.at ?? 0) - (this.kept[b]?.at ?? 0))
        .slice(0, keys.length - KEPT_MOST))
        delete this.kept[old];
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      const draft = `${this.file}.${process.pid}.draft`;
      writeFileSync(draft, JSON.stringify(this.kept));
      // A rename replaces the file whole, so a Listen stopped mid-write leaves the last full copy.
      renameSync(draft, this.file);
    } catch {
      // A folder Listen cannot write keeps the points for this run only; the card is still spoken.
    }
  }
}

/** The points in the model's answer, or undefined when it holds none Listen can speak. */
export function pointsFromAnswer(answer: string): string[] | undefined {
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  let read: unknown;
  try {
    read = JSON.parse(answer.slice(start, end + 1));
  } catch {
    return undefined;
  }
  const points = (read as { points?: unknown }).points;
  if (!Array.isArray(points)) return undefined;
  const spoken = points
    .filter((one): one is string => typeof one === "string")
    .map((one) => one.replace(/\s+/g, " ").trim())
    .filter((one) => one.length > 0)
    .map((one) => (one.length <= POINT_CHARS ? one : `${one.slice(0, POINT_CHARS)}…`))
    .slice(0, MOST_POINTS);
  return spoken.length > 0 ? spoken : undefined;
}

/** The instructions the model condenses with; served to a model, so English. */
function instructions(language: string): string {
  return [
    "You condense one card from Infinitary, a desktop app where AI agents ask a person to decide things, into the points the person hears read aloud.",
    "The person looks at the card's charts while listening, and the app reads the card's questions and buttons aloud itself.",
    `Write at most ${MOST_POINTS - 1} points, in the order the card makes them, its answer first. Each point is one short spoken sentence of at most 25 words and carries one main point the card makes.`,
    "Use plain spoken words: no markdown, no lists, no code, no file paths, no ids, hashes or links. Do not read out the buttons or questions, and do not recite every number a chart shows.",
    `Write the points in the language with the tag ${language}.`,
    'Answer with JSON only, in this shape: {"points": ["first point", "second point"]}',
  ].join("\n");
}

/**
 * Condensing through the Claude client on this computer: one headless run
 * with no tools and nothing saved, the card's words on its input. The
 * client signs in as `configDir`'s account, or the terminal's own login
 * when none is named (docs/listen.md, "Which Claude account it uses").
 */
export function claudeCondense(options: {
  scratch: string;
  configDir?: string;
  timeoutMs?: number;
}): Condense {
  return async (text, language) => {
    // Found at each card, so a client installed while Listen runs is used from the next card.
    const executable = resolveClaudeExecutable(hostEnv());
    if (!executable) return undefined;
    // Its module brings the Agent SDK, which sets the environment as it loads: it loads only for a run.
    const { CLAUDE_SESSION_ENV } = await import("@core/claude/claudeSessionOptions");
    mkdirSync(options.scratch, { recursive: true });
    return new Promise((resolve) => {
      const child = spawn(
        executable,
        [
          "-p",
          "--model",
          "haiku",
          "--output-format",
          "json",
          "--tools",
          "",
          "--strict-mcp-config",
          "--no-session-persistence",
          "--disable-slash-commands",
          // No source at all, as the app's own Claude sessions read none: the
          // person's settings, hooks and memory stay out of every condensing.
          "--setting-sources=",
          "--system-prompt",
          instructions(language),
        ],
        {
          cwd: options.scratch,
          env: { ...claudeEnvFor(hostEnv(), options.configDir), ...CLAUDE_SESSION_ENV },
          stdio: ["pipe", "pipe", "pipe"],
        },
      );
      let out = "";
      const timer = setTimeout(() => child.kill(), options.timeoutMs ?? CONDENSE_TIMEOUT_MS);
      child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
        out += chunk;
      });
      child.stderr.resume();
      child.on("error", () => {
        clearTimeout(timer);
        resolve(undefined);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code !== 0) return resolve(undefined);
        try {
          const result = JSON.parse(out) as { result?: unknown; is_error?: unknown };
          resolve(
            typeof result.result === "string" && result.is_error !== true
              ? pointsFromAnswer(result.result)
              : undefined,
          );
        } catch {
          resolve(undefined);
        }
      });
      // A client that exits before reading its input breaks the pipe; its close answers the run.
      child.stdin.on("error", () => undefined);
      child.stdin.end(text);
    });
  };
}
